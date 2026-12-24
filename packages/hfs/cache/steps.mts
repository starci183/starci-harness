// steps.mts - the plan `starci app check` hands the CLI and what comes back (contexts/project/check-cache.md, "Orchestration"). A step is one CLI command with its
// arguments, or a judge that reads what earlier steps came to and may ask for more steps. The CLI's orchestrator runs them; @starci/hfs starts no process of its own. The
// families keep the two seams they have always asked their children through, a node child (`HeavyNodeRun`) and a command (`CommandRun`): here each request becomes one step.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { HeavyNodeRequest, HeavyNodeResult, HeavyNodeRun, HeavyRunFacts } from '../runtime/scripts/api/node/run-node.mjs';
import type { CommandStep, More, Orchestrate, StepResult } from '../runtime/scripts/api/node/plan.mjs';

/** One command of a step that is no node child of the harness: an npm script, an install, a step of the app's CI, a tool. `argv` runs without a shell. */
export interface CommandRequest {
  readonly kind: 'build' | 'install';
  readonly label: string;
  readonly cwd: string;
  readonly argv: readonly string[];
  readonly env: NodeJS.ProcessEnv;
}

/** Runs one command and answers its exit and output. */
export type CommandRun = (request: CommandRequest) => Promise<HeavyRunFacts & { readonly status: number | null; readonly stdout: string; readonly stderr: string; readonly error?: NodeJS.ErrnoException | undefined; readonly peakMb?: number | undefined }>;

/** Starts a command npm does not hold (command-worker.mts): `npm exec` runs a program of the install or a node file, and this is the node file. */
const COMMAND_WORKER = fileURLToPath(new URL('./command-worker.mjs', import.meta.url));

/** The reason the CLI gives a child whose deadline was reached. */
const TIMED_OUT = 'timeout';

/** `node <file> <args>` as a step. The file comes first: what node itself needs (a preload) goes in NODE_OPTIONS of the request's environment. */
export function nodeStep(request: HeavyNodeRequest): CommandStep {
  return {
    id: request.label, label: request.label, command: 'npm exec', args: ['--kind', request.kind, '--', 'node', ...request.args], cwd: request.cwd,
    baseEnv: request.env, env: { NODE_OPTIONS: (request.env ?? process.env)['NODE_OPTIONS'] ?? '' },
    cacheMode: request.cacheMode, workers: request.workers, workloadDir: request.workloadDir, timeoutMs: request.timeoutMs, maxOutputBytes: request.maxBuffer, restartable: request.restartable,
  };
}

/**
 * A command as a step: `npm run <script>` and `npm ci` by the CLI commands of those names, `node <file>` by `npm exec`, anything else through the worker. A build is the app's own
 * (`appBuild`), never a package build of the harness; what a stop part way leaves of any of them the check cannot vouch for, so none may be restarted.
 */
export function commandStep(request: CommandRequest): CommandStep {
  const kind = request.kind === 'build' ? 'appBuild' : request.kind;
  const [tool = '', verb = '', ...rest] = request.argv;
  const base = { id: request.label, label: request.label, cwd: request.cwd, baseEnv: request.env, env: { NODE_OPTIONS: request.env['NODE_OPTIONS'] ?? '' }, restartable: false };
  if (tool === 'npm' && verb === 'ci') return { ...base, command: 'npm ci', args: [] };
  if (tool === 'npm' && verb === 'run') return { ...base, command: 'npm run', args: [rest[0] ?? '', '--kind', kind, ...(rest.length > 1 ? ['--', ...rest.slice(1)] : [])] };
  const node = path.resolve(tool) === path.resolve(process.execPath) ? request.argv.slice(1) : [COMMAND_WORKER, ...request.argv];
  return { ...base, command: 'npm exec', args: ['--kind', kind, '--', 'node', ...node] };
}

interface Outcome { readonly exitCode?: unknown; readonly stdout?: unknown; readonly stderr?: unknown; readonly peakMb?: unknown; readonly startedAt?: unknown; readonly endedAt?: unknown; readonly workers?: unknown }

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const number = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined);
const time = (value: unknown): number | undefined => (typeof value === 'string' ? Date.parse(value) : undefined);

/**
 * What a command step came to, as the families read a child: its exit, its output, when it ran and what it took. A child that did not exit by itself names why, its deadline as
 * ETIMEDOUT, which is a verdict of its caller and not an interrupted run. A step the CLI refused before it ran throws with the CLI's own code.
 */
export function childOf(result: StepResult): HeavyNodeResult {
  const outcome = (typeof result.output === 'object' && result.output !== null ? result.output : {}) as Outcome;
  const reason = result.reason ?? `the step is ${result.state}`;
  if (!('exitCode' in outcome)) {
    const code = /^([A-Z][A-Z0-9_]+): /u.exec(reason)?.[1] ?? 'CLI_TOOL_INCOMPLETE';
    throw Object.assign(new Error(`${result.id}: ${reason}`), { code, ...(code === 'HOST_HELD' ? { exitCode: 75 } : {}) });
  }
  const status = number(outcome.exitCode) ?? null;
  const late = reason === TIMED_OUT;
  const error = status !== null || result.state === 'measured' ? undefined
    : late ? Object.assign(new Error('child deadline reached'), { code: 'ETIMEDOUT' }) : Object.assign(new Error(reason), { code: 'CLI_TOOL_INCOMPLETE' });
  return {
    status, signal: null, stdout: text(outcome.stdout), stderr: text(outcome.stderr), error, peakMb: number(outcome.peakMb), workers: number(outcome.workers),
    startedAt: time(outcome.startedAt), endedAt: time(outcome.endedAt), state: late ? 'failed' : result.state === 'skipped' ? 'stopped' : result.state,
  };
}

const oneOf = async (more: More, step: CommandStep): Promise<HeavyNodeResult> => {
  const [result] = await more([step]);
  if (result === undefined) throw new Error(`${step.id}: the orchestrator answered nothing`);
  return childOf(result);
};

/** The node seam of a family, each child one step of its judge. */
export const nodeRunOf = (more: More): HeavyNodeRun => (request) => oneOf(more, nodeStep(request));

/** The command seam of a family, each command one step of its judge. */
export const commandRunOf = (more: More): CommandRun => (request) => oneOf(more, commandStep(request));

/** The refusal of a verb that has children to run and was given no orchestrator. */
export const orchestratorOf = (given: Orchestrate | undefined): Orchestrate => given ?? (() => Promise.reject(Object.assign(new Error('HFS_NODE_GOVERNOR_MISSING: run this check through starci-harness'), { code: 'HFS_NODE_GOVERNOR_MISSING' })));

/** Runs `work` as the one judge of a plan, for a verb whose children need no order among them, and gives back its answer or its error. */
export async function asOneStep<T>(orchestrate: Orchestrate | undefined, id: string, work: (execute: HeavyNodeRun, run: CommandRun) => Promise<T>): Promise<T> {
  let answer: { readonly value: T } | { readonly error: unknown } | undefined;
  const [result] = await orchestratorOf(orchestrate)([{ id, judge: async (more) => {
    try { answer = { value: await work(nodeRunOf(more), commandRunOf(more)) }; } catch (error) { answer = { error }; throw error; }
    return undefined;
  } }]);
  if (answer === undefined) throw new Error(`${id} did not run: ${result?.reason ?? 'the orchestrator answered nothing'}`);
  if ('error' in answer) throw answer.error;
  return answer.value;
}
