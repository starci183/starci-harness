// `be-boot-entry-failed`: a back-end app that declares a boot entry (hfs.json sides.be.apps[].boot) composes that entry for real, without listening: the worker
// loads the entry's module from source and runs NestFactory.createApplicationContext(root, { abortOnError: false }), then closes it. The proof
// of `be-app-boot-proof-missing` compiles the AppModule with fixture options and doubles; this one runs the composition a command of the app boots (a seed, a job, the
// server), so a provider a module injects and another module does not export, which the doubles and the type check both pass, fails the gate
// instead of the bring-up. Lifecycle hooks (onModuleInit and the rest) never run and the network is shut, so only the wiring is judged; the child
// gets NODE_ENV=test and the declared stub env, never the host's. `starci app ci boot` runs it (check/boot-entry-check.mts). A Nest wiring exception is BE_BOOT_ENTRY_FAILED with Nest's own message
// (redacted: the declared values masked, URL credentials and secret-named pairs blanked); any other failure (an import that throws, a config
// parser the stub env does not satisfy) is BE_BOOT_ENTRY_UNJUDGED naming it: an entry nobody judged is no proof.
import fs from 'node:fs';
import path from 'node:path';
import { childrenInTurn, runHeavyNode, type HeavyNodeRun } from '../../api/node/run-node.mjs';
import { fileURLToPath } from 'node:url';
import { isMain } from '../../lib/is-main.mjs';
import { maskValues } from '../../lib/error-tail.mjs';
import { redactText } from '../../lib/redact.mjs';
import { answerOf, answerOnly, blockNetwork, BOOT_PROOF_TIMEOUT, sourceLoader, startedRoot, WORKER_OUTPUT_BYTES, workerBudget, type WiringFinding } from './app-wiring.mjs';

export const BOOT_ENTRY_FAILED = 'BE_BOOT_ENTRY_FAILED';
export const BOOT_ENTRY_UNJUDGED = 'BE_BOOT_ENTRY_UNJUDGED';
const WORKER = fileURLToPath(import.meta.url);
const DEFAULT_TIMEOUT = 15000;
/** The most characters of a Nest message a finding carries (Nest's "Potential solutions" block is about 900). */
const MESSAGE_LIMIT = 2000;
/** The hooks of Nest's application context that run lifecycle callbacks; they are replaced by no-ops so only the wiring runs. */
const HOOKS = ['callInitHook', 'callBootstrapHook', 'callDestroyHook', 'callBeforeShutdownHook', 'callShutdownHook'];
/** The exceptions Nest throws for a composition that cannot be built, by class name. */
const WIRING_ERRORS = new Set(['UnknownDependenciesException', 'UndefinedDependencyException', 'UnknownExportException', 'UnknownModuleException', 'UndefinedModuleException', 'InvalidModuleException', 'InvalidClassModuleException', 'InvalidClassException', 'CircularDependencyException']);
const WIRING_MESSAGE = /Nest (?:can't|cannot|could not) (?:resolve dependencies|export|find)|circular dependency|undefined module/iu;

/** One boot entry a back-end app declares. */
export interface BootEntry { readonly app: string; readonly kind: string | undefined; readonly module: string; readonly export: string; readonly factory: string | undefined; readonly env: Readonly<Record<string, string>>; readonly timeoutMs: number }
/** The repository fields the boot check reads. */
export interface BootRepo { sides?: { be?: { apps?: readonly { name: string; kind?: string | undefined; boot?: unknown }[] | undefined } | undefined } | undefined }
/** What a run of the boot check answers: its findings and the apps it ran with the state of each. */
export interface BootResult { ok: boolean; status: string; findings: WiringFinding[]; apps: string[]; states: { app: string; state: 'green' | 'red' | 'not judged' }[] }

/** The default module file of an app's boot entry, relative to the back-end root. */
export const defaultBootModule = (app: string): string => `apps/${app}/src/app.module.ts`;

/** The boot entries `repo` declares, in declaration order; the shape is judged with the rest of hfs.json (declaration-shape.mts), so a malformed one is skipped here. */
export function bootEntries(repo: BootRepo | undefined): BootEntry[] {
  return (repo?.sides?.be?.apps ?? []).flatMap((app) => {
    const boot = app.boot as Record<string, unknown> | undefined;
    if (typeof boot !== 'object' || boot === null || Array.isArray(boot)) return [];
    const env = Object.fromEntries(Object.entries((boot.env ?? {}) as Record<string, unknown>).filter((pair): pair is [string, string] => typeof pair[1] === 'string'));
    return [{ app: app.name, kind: app.kind, module: typeof boot.module === 'string' ? boot.module : defaultBootModule(app.name), export: typeof boot.export === 'string' ? boot.export : 'AppModule', factory: typeof boot.factory === 'string' ? boot.factory : undefined, env, timeoutMs: Number.isInteger(boot.timeoutMs) && Number(boot.timeoutMs) >= 1000 ? Number(boot.timeoutMs) : DEFAULT_TIMEOUT }];
  });
}

const finding = (entry: BootEntry, prefix: string, code: string, level: 'error' | 'warning', reason: string, message: string): WiringFinding =>
  ({ code, level, path: `${prefix}${entry.module}`, reason, message });

/** `work`, refused as a timeout when it has not settled after `timeout` ms. */
async function within<T>(work: Promise<T>, timeout: number): Promise<T> {
  let deadline: NodeJS.Timeout | undefined;
  const expired = new Promise<never>((_, reject) => { deadline = setTimeout(() => { const error = new Error('boot deadline'); error.name = 'BootTimeout'; reject(error); }, timeout); });
  try { return await Promise.race([work, expired]); } finally { clearTimeout(deadline); }
}

interface WorkerInput { repoRoot: string; kind: string | undefined; module: string; export: string; factory: string | undefined; timeout: number }
interface WorkerAnswer { ok: boolean; wiring?: boolean; name?: string; message?: string }

/** The worker: composes the entry's root and closes it. Lifecycle hooks are replaced by no-ops and the network is shut before any app source loads. */
// reason: Nest, the entry's module and its exports are dynamically required from the app's own installed packages and source.
async function bootWorker({ repoRoot, kind, module, export: exportName, factory, timeout }: WorkerInput, reply: (answer: WorkerAnswer) => void): Promise<void> {
  blockNetwork();
  const entry = path.join(repoRoot, module);
  const require = sourceLoader(repoRoot, entry, null, true);
  const Nest = require('@nestjs/core');
  for (const hook of HOOKS) if (typeof Nest.NestApplicationContext?.prototype?.[hook] === 'function') Nest.NestApplicationContext.prototype[hook] = async () => undefined;
  try {
    const exported = require(entry);
    const compose = async (): Promise<{ close(): Promise<void> }> => {
      const root = factory === undefined ? exported[exportName] : await exported[factory]?.();
      if (root === undefined || root === null) throw new Error(`${module} exports no ${factory === undefined ? exportName : `${factory}()`} root`);
      // A factory may return an application context it composed itself (a testing module with the infrastructure doubled), which is closed as it is.
      if (typeof root === 'object' && typeof root.close === 'function' && typeof root.get === 'function') return root;
      return Nest.NestFactory.createApplicationContext(startedRoot(require, kind, root), { abortOnError: false, logger: false });
    };
    const context = await within<{ close(): Promise<void> }>(compose(), timeout);
    await within(context.close(), timeout);
    reply({ ok: true });
  } catch (error) {
    const cause = error as { constructor?: { name?: string }; name?: string; message?: unknown } | null;
    const name = String(cause?.constructor?.name ?? cause?.name ?? 'Error');
    const message = String(cause?.message ?? error);
    reply({ ok: false, wiring: WIRING_ERRORS.has(name) || WIRING_MESSAGE.test(message), name: name === 'Error' ? String(cause?.name ?? name) : name, message });
  }
}

/** The message a finding carries: the declared stub values masked, the shared redaction run, cut to MESSAGE_LIMIT. */
function safeMessage(message: string, entry: BootEntry): string {
  const clean = redactText(maskValues(message, Object.values(entry.env))).trim();
  return clean.length > MESSAGE_LIMIT ? `${clean.slice(0, MESSAGE_LIMIT)}...` : clean;
}

/** The finding of one entry's worker answer, or none when it composed. */
function findingOf(entry: BootEntry, prefix: string, answer: WorkerAnswer | null, exitOk: boolean): WiringFinding[] {
  const where = `${prefix}${entry.module}`;
  if (answer === null) return [finding(entry, prefix, BOOT_ENTRY_UNJUDGED, 'error', 'boot worker answered nothing', `${where}: the boot entry of the ${entry.app} app reached no verdict (its worker ${exitOk ? 'answered nothing readable' : 'failed'}); rerun starci app ci boot`)];
  if (answer.ok) return [];
  const message = safeMessage(answer.message ?? '', entry);
  if (answer.wiring === true) return [finding(entry, prefix, BOOT_ENTRY_FAILED, 'error', 'Nest refused the composition', `${where}: the boot entry of the ${entry.app} app does not compose (${answer.name ?? 'Error'}): ${message}\nthe stack seed and every command that boots this entry fail with it; the proof of \`be-app-boot-proof-missing\` compiles the AppModule with doubles and does not run this composition`)];
  return [finding(entry, prefix, BOOT_ENTRY_UNJUDGED, 'error', 'boot failed outside the wiring', `${where}: the boot entry of the ${entry.app} app failed before its wiring was judged (${answer.name ?? 'Error'}: ${message}); stub what it reads in hfs.json sides.be.apps[].boot.env, or fix the import`)];
}

/** Runs every declared boot entry in its own child (the heavy governor admits each) and answers the findings. */
export async function appBootAsync({ repoRoot, repo, execute, timeout }: { repoRoot: string; repo: BootRepo; execute?: HeavyNodeRun | undefined; timeout?: number }): Promise<BootResult> {
  const entries = bootEntries(repo);
  if (entries.length === 0) return { ok: true, status: 'skipped', findings: [], apps: [], states: [] };
  const appRoot = Boolean(repo.sides);
  const beRoot = appRoot ? path.join(repoRoot, 'be') : repoRoot;
  const prefix = appRoot ? 'be/' : '';
  const findings: WiringFinding[] = [];
  const states: BootResult['states'] = [];
  /** Records the state of `entry` from the findings its run added. */
  const settle = (entry: BootEntry, added: readonly WiringFinding[]): void => { states.push({ app: entry.app, state: added.length === 0 ? 'green' : added.some((item) => item.code === BOOT_ENTRY_FAILED) ? 'red' : 'not judged' }); };
  const children = childrenInTurn();
  for (const entry of entries) {
    if (!fs.existsSync(path.join(beRoot, entry.module))) {
      findings.push(finding(entry, prefix, BOOT_ENTRY_FAILED, 'error', 'boot module is missing', `${prefix}${entry.module}: the boot entry of the ${entry.app} app names a module file the app does not hold; restore it or fix hfs.json sides.be.apps[].boot.module`));
      settle(entry, findings.slice(-1));
      continue;
    }
    const limit = timeout ?? entry.timeoutMs;
    const budget = workerBudget(limit);
    const args = [WORKER, '--worker', JSON.stringify({ repoRoot: beRoot, kind: entry.kind, module: entry.module, export: entry.export, factory: entry.factory, timeout: limit } satisfies WorkerInput)];
    const env = { NODE_ENV: 'test', ...entry.env };
    const run = async () => runHeavyNode(execute, { kind: 'test', label: 'ci boot entry', workers: 1, args, cwd: beRoot, env, timeoutMs: budget, maxBuffer: WORKER_OUTPUT_BYTES });
    let result = await children.of(run);
    if (result === undefined) continue;
    if (result?.error?.code === 'ETIMEDOUT') result = await children.of(run);
    if (result === undefined) continue;
    if (result?.error?.code === 'ETIMEDOUT') {
      findings.push(finding(entry, prefix, BOOT_PROOF_TIMEOUT, 'warning', 'proof worker timed out', `${prefix}${entry.module}: the boot entry check reached no verdict: its worker ran out of its ${Math.round(budget / 1000)} s budget twice (the host is loaded); rerun starci app ci boot when the host is quieter`));
      settle(entry, findings.slice(-1));
      continue;
    }
    const said = answerOf(result?.stdout) as WorkerAnswer | null | undefined;
    const answer = typeof said?.ok === 'boolean' ? said : null;
    const added = findingOf(entry, prefix, answer, result?.status === 0);
    findings.push(...added);
    settle(entry, added);
  }
  children.end();
  return { ok: findings.every((item) => item.level !== 'error'), status: 'checked', apps: entries.map((entry) => entry.app), findings, states };
}

if (isMain(import.meta.url) && process.argv[2] === '--worker') {
  const answer = answerOnly();
  /** Ends the process once the answer is flushed: a handle the app left open must not hold the check. */
  const reply = (said: WorkerAnswer): void => answer(said, () => process.exit(0));
  try { await bootWorker(JSON.parse(process.argv[3] as string) as WorkerInput, reply); } catch (error) { reply({ ok: false, wiring: false, name: 'BootWorker', message: String((error as Error)?.message ?? error) }); }
}
