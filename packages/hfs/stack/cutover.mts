// cutover.mts - the deploy guard of an environment pending its cutover (contexts/project/cutover/cutover-deploy.yaml). While
// `environments.<env>/<stack>.cutover` is in .starcistacks/application-stacks.yaml (sound, expired or malformed alike), `stack deploy` in every form
// (the image form, `--ci-run` from the managed stack-deploy.yml, the one-command `--urgent`, `--adopt`) and `stack prepare --execute` refuse that
// environment with STACK_CUTOVER_PENDING before anything is read from the server, so nothing half-migrated can reach it. The cutover runbook
// removes the block as its last step; only then does the environment deploy again. Rollback, which redeploys a release the environment already
// accepted, and the read-only verbs stay open.
//   starci app stack cutover [--json]     which units wait for their cutover, judged against today's date (UTC). It reads the declaration only.
// The plan job of ci.yml runs it on a release tag, before any job reaches a unit: the step output `cutover` is the JSON map of the pending units
// ({ "<env>/<stack>": { reason, until } }), so the jobs of those units are left out and every other unit keeps its gate. The declaration is read
// from the checked-out release at run time, never at sync: it can expire, or be removed, between the sync and the tag. One declaration that is
// expired (HFS_CUTOVER_EXPIRED) or not sound (HFS_CUTOVER_DECLARATION_INVALID), or a file that cannot be read, fails the step and writes no output.
import fs from 'node:fs';
import path from 'node:path';
import { declaredCutovers, pendingCutovers, todayOf } from '../runtime/scripts/lib/stack-cutover.mjs';
import { DECLARATION, STACK_ROOT, readDeclaration } from '../runtime/scripts/lib/stack-declaration.mjs';
import type { StackContext } from './context.mjs';
import { EXIT, refusal } from './errors.mjs';

/** The refusal code of a deploy to an environment pending its cutover. */
export const CUTOVER_PENDING = 'STACK_CUTOVER_PENDING';

/** True when `action` with `argv` would change what runs on the environment: any deploy, an executed prepare. */
export const deploysTo = (action: string | undefined, argv: readonly string[]): boolean => action === 'deploy' || (action === 'prepare' && argv.includes('--execute'));

/** The `--env` value of an argv (`--env <v>`), or undefined. */
function envOf(argv: readonly string[]): string | undefined {
  const at = argv.indexOf('--env');
  return at < 0 ? undefined : argv[at + 1];
}

/** Refuses a deploying verb on an environment that declares a cutover; returns nothing otherwise. */
export function refuseCutoverPending(repoRoot: string, action: string | undefined, argv: readonly string[], today: string = todayOf()): void {
  if (!deploysTo(action, argv)) return;
  const env = envOf(argv);
  if (env === undefined) return;
  const read = declaredCutovers(repoRoot, today);
  if (!read.present.includes(env)) return;
  const declared = read.declared[env];
  const state = declared === undefined
    ? 'its cutover block is not sound (starci app check names the problem)'
    : `it is pending its cutover until ${declared.until}${declared.expired ? ' (expired)' : ''}: ${declared.reason.replace(/\.$/u, '')}`;
  throw refusal(CUTOVER_PENDING, `stack ${String(action)} --env ${env}: ${state}. Nothing was changed. Run the environment's cutover runbook; its last step removes environments.${env}.cutover from .starcistacks/application-stacks.yaml, and only then does ${env} deploy (contexts/project/cutover/cutover-pending.yaml)`);
}

/** Text as the data of a GitHub workflow command (`::notice::<data>`). */
const commandData = (value: string): string => value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');

/** `stack cutover`: prints the units pending their cutover and hands them to the release run; red on an expired or unsound declaration. */
export async function reportCutovers(ctx: StackContext, argv: readonly string[]): Promise<number> {
  const unknown = argv.find((arg) => arg !== '--json');
  if (unknown !== undefined) throw refusal('STACK_USAGE', `stack cutover takes no ${unknown}: it reads every unit of the declaration, and its one flag is --json`);
  const { CUTOVER_DECLARATION_INVALID, cutoverDeclarationFindings } = await import('../runtime/scripts/hfs/check-cutover.mjs');
  const file = readDeclaration(path.join(ctx.cwd, STACK_ROOT, DECLARATION));
  const today = todayOf();
  const read = declaredCutovers(ctx.cwd, today);
  const findings = file.doc === undefined
    ? [{ code: CUTOVER_DECLARATION_INVALID, message: `${STACK_ROOT}/${DECLARATION} cannot be read (${String(file.error)}), so no unit is known to wait for its cutover` }]
    : cutoverDeclarationFindings(read, today).map(({ code, message }) => ({ code, message }));
  const github = ctx.env['GITHUB_ACTIONS'] === 'true';
  const ok = findings.length === 0;
  const units = ok ? pendingCutovers(read).map(({ env, reason, until }) => ({ unit: env, reason: reason.replaceAll(/\s+/gu, ' '), until })) : [];
  const lines = units.map(({ unit, reason, until }) => `${unit} waits for its cutover until ${until}: ${reason}`);
  if (argv.includes('--json')) ctx.stdout(`${JSON.stringify({ verb: 'cutover', ok, pending: units, findings }, null, 2)}\n`);
  else if (ok && lines.length === 0) ctx.stdout('no unit waits for its cutover\n');
  else for (const line of lines) ctx.stdout(github ? `::notice title=cutover pending::${commandData(line)}\n` : `${line}\n`);
  for (const { code, message } of findings) ctx.stderr(`${github ? '::error::' : 'starci app stack: '}${commandData(`${code}: ${message}`)}\n`);
  if (!ok) return EXIT.failed;
  if (github && ctx.env['GITHUB_OUTPUT']) fs.appendFileSync(ctx.env['GITHUB_OUTPUT'], `cutover=${JSON.stringify(Object.fromEntries(units.map(({ unit, ...rest }) => [unit, rest])))}\n`);
  if (github && ctx.env['GITHUB_STEP_SUMMARY']) fs.appendFileSync(ctx.env['GITHUB_STEP_SUMMARY'], lines.map((line) => `cutover pending: ${line} (this run does not contact it, contexts/project/cutover/cutover-pending.yaml)\n\n`).join(''));
  return EXIT.ok;
}
