// local-cli.mts - the dev actions of `starci app stack` (contexts/project/dev-stack/dev-verbs.yaml): doctor, up, down and logs, and prepare, status and verify when the
// named environment runs docker-compose. Each takes only its own flags; effects (up, down, prepare) are dry runs until --execute.
//   starci app stack build   --env <env> [--execute]    (local Docker build and push to images.devRegistry.host)
//   starci app stack doctor  --env <env>
//   starci app stack prepare --env <env> [--execute]
//   starci app stack up      --env <env> [--execute] [--timeout <seconds>] [--watch] [--with <on-demand process>[,<name>]]
//   starci app stack restart --env <env> --process <name>[,<name>] [--execute] [--timeout <seconds>] [--watch]   (local-restart.mts)
//   starci app stack status  --env <env>
//   starci app stack logs    --env <env> --service <name> [--lines <n>]
//   starci app stack verify  --env <env>
//   starci app stack down    --env <env> [--execute]
//   starci app stack db-upgrade --env <env> [--old-image <ref>] [--execute]   (contexts/project/data/postgres-major.yaml, local-db-upgrade.mts)
import { loadLocalConfig, isLocalEnvironment } from './local-config.mjs';
import type { LocalConfig } from './local-config.mjs';
import { localEngine } from './local-run.mjs';
import type { Spawn, SpawnOptions, StackContext } from './context.mjs';
import { EXIT, refusal } from './errors.mjs';
import type { ActionResult } from './remote.mjs';
import type { LocalDeps } from './local-run.mjs';

/** The actions that exist only for a dev environment. */
export const LOCAL_ONLY = Object.freeze(['doctor', 'up', 'restart', 'down', 'logs'] as const);
/** The actions a swarm environment already has, which a docker-compose environment answers with its dev implementation. */
export const LOCAL_SHARED = Object.freeze(['build', 'prepare', 'status', 'verify', 'db-upgrade'] as const);
/** True when `value` is an action only a dev environment has. */
export const isLocalOnly = (value: unknown): boolean => (LOCAL_ONLY as readonly unknown[]).includes(value);
/** True when `value` is an action both kinds have. */
export const isLocalShared = (value: unknown): boolean => (LOCAL_SHARED as readonly unknown[]).includes(value);

const FLAGS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  build: ['--execute'], doctor: [], up: ['--execute', '--timeout', '--only', '--watch', '--with'], restart: ['--execute', '--timeout', '--process', '--watch'], down: ['--execute'], logs: ['--service', '--lines'], prepare: ['--execute'], status: [], verify: [], 'db-upgrade': ['--execute', '--old-image'],
});
const VALUES = new Set(['--env', '--timeout', '--service', '--lines', '--old-image', '--only', '--process', '--with']);

/** The parsed flags of a dev action. */
export interface LocalFlags { env?: string; json: boolean; execute: boolean; watch: boolean; timeout?: string; service?: string; lines?: string; 'old-image'?: string; only?: string; process?: string; with?: string }

/** Parses the flags of one dev action; a flag of another action, an unknown flag and a missing value are refusals. */
export function parseLocalFlags(action: string, argv: readonly string[]): LocalFlags {
  const own = new Set(['--env', '--json', ...(FLAGS[action] ?? [])]);
  const flags: LocalFlags = { json: false, execute: false, watch: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] as string;
    if (!arg.startsWith('--')) throw refusal('STACK_USAGE', `stack ${action} takes no operand (got ${arg})`);
    if (!own.has(arg)) throw refusal('STACK_USAGE', `stack ${action} takes no ${arg}: its flags are ${[...own].join(', ')}`);
    if (arg === '--json') flags.json = true;
    else if (arg === '--execute') flags.execute = true;
    else if (arg === '--watch') flags.watch = true;
    else if (VALUES.has(arg)) {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) throw refusal('STACK_USAGE', `${arg} needs a value`);
      index += 1;
      (flags as unknown as Record<string, string>)[arg.slice(2)] = value;
    }
  }
  if (flags.env === undefined) throw refusal('STACK_USAGE', `stack ${action} names its environment with --env <env>`);
  return flags;
}

const whole = (value: string | undefined, name: string, fallback: number): number => {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw refusal('STACK_USAGE', `${name} must be a whole number`);
  return parsed;
};

type LocalHandler = (ctx: StackContext, local: LocalConfig, options: Record<string, unknown>, deps?: LocalDeps) => Promise<ActionResult>;

/** The module of each dev action. */
const MODULES: Record<string, [string, string]> = {
  build: ['./local-images.mjs', 'buildLocal'], doctor: ['./local-doctor.mjs', 'doctorLocal'], prepare: ['./local-prepare.mjs', 'prepareLocal'], up: ['./local-up.mjs', 'upLocal'], restart: ['./local-restart.mjs', 'restartLocal'], status: ['./local-status.mjs', 'statusLocal'],
  logs: ['./local-logs.mjs', 'logsLocal'], verify: ['./local-verify.mjs', 'verifyLocal'], down: ['./local-down.mjs', 'downLocal'],
  'db-upgrade': ['./local-db-upgrade.mjs', 'upgradeLocal'],
};

/** Runs one dev action and returns the exit code. */
export async function runLocal(ctx: StackContext, action: string, argv: readonly string[], deps: LocalDeps = {}): Promise<number> {
  const flags = parseLocalFlags(action, argv);
  const local = loadLocalConfig({ repoRoot: ctx.cwd, env: flags.env as string });
  const [file, name] = MODULES[action] as [string, string];
  const handler = (await import(file) as Record<string, LocalHandler>)[name] as LocalHandler;
  // Preserve the lazy custody getter. Docker probes, volume commands and Compose must observe the same engine.
  const spawn = ((command: string, args: readonly string[], options: SpawnOptions = {}) => ctx.spawn(command, args, command === 'docker'
    ? { ...options, env: localEngine(options.env ?? ctx.env) } : options)) as Spawn;
  const localContext: StackContext = Object.create(ctx, { spawn: { value: spawn } });
  const result = await handler(localContext, local, { execute: flags.execute, timeoutSeconds: whole(flags.timeout, '--timeout', 180), service: flags.service, only: flags.only, with: flags.with, process: flags.process, watch: flags.watch, lines: whole(flags.lines, '--lines', 200), oldImage: flags['old-image'] }, deps);
  if (flags.json) ctx.stdout(`${JSON.stringify({ verb: action, ok: result.ok, ...result.data }, null, 2)}\n`);
  else for (const line of result.lines) ctx.stdout(`${line}\n`);
  if (result.refused) {
    ctx.stderr(`starci app stack: ${result.refused.code}: ${result.refused.message}\n`);
    return EXIT.refused;
  }
  return result.ok ? EXIT.ok : EXIT.failed;
}

export { isLocalEnvironment };
