// run-node.mts — `node <args>` with this process's node binary, waited for: a runtime script (or `-e`/`--test`) as a child
// whose output the caller reads. Returns the spawnSync result {status, stdout, stderr, error, signal} (utf8 text).
import type { SpawnSyncOptions, SpawnSyncReturns } from 'node:child_process';
import { nodeSpawn } from './lib.mjs';
import { assertMutationFence } from '../../lib/mutation-fence.mjs';
import { withTempEnv } from '../../../engine/temp-root.mjs';

/** Told of each chunk a child prints, as it prints it. A CLI before 2.2.1 never calls it. */
export type OnOutput = (chunk: Buffer, stream: 'stdout' | 'stderr') => void;

/** A concrete Node child the CLI starts, in the turns it gives the children of a run. */
export interface HeavyNodeRequest {
  readonly kind: 'tsc' | 'eslint' | 'test';
  readonly label: string;
  readonly args: readonly string[];
  readonly cwd: string;
  /** When supplied, this is the entire child environment, not an overlay. */
  readonly env?: NodeJS.ProcessEnv | undefined;
  readonly timeoutMs?: number | undefined;
  /** The most workers a test run may take, when its caller caps it (a run of one or two named specs); without it the run is sized by the CLI. */
  readonly workers?: number | undefined;
  /** The most output the child may print, in bytes: past it the run fails, never cut silently. */
  readonly maxBuffer: number;
  readonly onOutput?: OnOutput | undefined;
}

/** How a run of the CLI's ledger ended. */
export type HeavyState = 'passed' | 'failed' | 'stopped' | 'lost';

/** What the CLI says of a heavy child besides its output: how it ended and when it ran. The times are epoch ms, the start its own and never its waiting. */
export interface HeavyRunFacts {
  readonly state?: HeavyState | undefined;
  readonly startedAt?: number | undefined;
  readonly endedAt?: number | undefined;
  /** The workers a test run was given. */
  readonly workers?: number | undefined;
}

/** Normal red exits are measurements; an interrupted child is not one. */
export interface HeavyNodeResult extends HeavyRunFacts {
  readonly status: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly error?: NodeJS.ErrnoException | undefined;
}

/** The CLI starts and captures each actual child, never the composite app command. */
export type HeavyNodeRun = (request: HeavyNodeRequest) => Promise<HeavyNodeResult>;

/** Execution infrastructure reached no complete measurement; the contract finder cannot turn it into a source finding. */
export const isNodeExecutionRefusal = (error: unknown): boolean => error instanceof Error && 'code' in error && typeof error.code === 'string' && ['CLI_TOOL_INCOMPLETE', 'CLI_TOOL_MISSING', 'CLI_TOOL_NOT_STARTED', 'HFS_NODE_RUNNER_MISSING', 'HFS_NODE_INCOMPLETE'].includes(error.code);

/** A child's result, once its run is one to judge: a stopped or lost one is incomplete, whatever it printed. */
export function judgedRun<R extends HeavyRunFacts>(result: R, label: string): R {
  if (result.state === 'stopped' || result.state === 'lost') throw Object.assign(new Error(`${label} did not complete: its run is ${result.state}`), { code: 'HFS_NODE_INCOMPLETE' });
  return result;
}

/**
 * Hands every child of a list to the runner at once and waits for all of them: the CLI decides how many run together. The answers come back in list
 * order, whatever order the children ended in. A child that failed stops none of the others, and the list ends with the first error in list order only when every child has
 * ended, so none is left running unobserved.
 */
export async function allChildren<R>(children: readonly (() => Promise<R>)[]): Promise<R[]> {
  const settled = await Promise.allSettled(children.map((child) => Promise.resolve().then(child)));
  const errors = settled.flatMap((one) => (one.status === 'rejected' ? [one.reason as unknown] : []));
  if (errors.length > 0) throw errors[0];
  return settled.map((one) => (one as PromiseFulfilledResult<R>).value);
}

/** Keeps the runtime's mutation fence and temporary-directory custody before crossing the CLI execution port. */
export async function runHeavyNode(run: HeavyNodeRun | undefined, request: HeavyNodeRequest): Promise<HeavyNodeResult> {
  if (run === undefined) throw Object.assign(new Error('HFS_NODE_RUNNER_MISSING: run this check through starci-harness'), { code: 'HFS_NODE_RUNNER_MISSING' });
  assertMutationFence({ kind: 'node-effect', args: request.args });
  return judgedRun(await run({ ...request, env: withTempEnv({ env: request.env ?? process.env }).env }), request.label);
}

/** A partial compiler/test report cannot be read as a verdict. */
export function completedNode(result: HeavyNodeResult, label: string): HeavyNodeResult {
  if (result.error !== undefined || result.signal !== null || result.status === null) throw Object.assign(new Error(`${label} did not complete: ${incompleteReason(result)}`), { code: 'HFS_NODE_INCOMPLETE' });
  return result;
}

/** What V8 prints when a program runs out of its heap. */
export const HEAP_EXHAUSTED = /JavaScript heap out of memory|Reached heap limit|Allocation failed - JavaScript heap|ERR_WORKER_OUT_OF_MEMORY/u;

/**
 * Why a child ended without a measurement, in one line: the V8 heap it ran out of, the signal that killed it (SIGKILL with no message of its own is
 * most often the kernel's out-of-memory killer or a runner's deadline), its spawn error, else no exit status; then the last lines it wrote to stderr.
 */
export function incompleteReason(result: Pick<HeavyNodeResult, 'status' | 'signal' | 'stderr' | 'error'>): string {
  const stderr = String(result.stderr ?? '');
  const tail = stderr.split('\n').map((line) => line.trim()).filter(Boolean).slice(-3).join(' | ').slice(0, 400);
  const cause = HEAP_EXHAUSTED.test(stderr)
    ? `it ran out of JavaScript heap (${/--max-old-space-size=(\d+)/u.exec(String(process.env.NODE_OPTIONS ?? ''))?.[1] ?? 'the default'} MiB in NODE_OPTIONS of this process; the child's own limit is in its arguments)${result.signal === null ? '' : `, ${result.signal}`}`
    : result.signal === 'SIGKILL'
      ? 'killed by SIGKILL with no message of its own: most often the out-of-memory killer of the host or a deadline of the runner'
      : result.signal !== null
        ? `killed by ${result.signal}`
        : result.error !== undefined
          ? `${result.error.code ?? 'error'}: ${result.error.message}`
          : 'it ended without an exit status';
  return tail === '' ? cause : `${cause}; stderr: ${tail}`;
}

/** The heap a child ran under, in the line the CLI closes the output of one that used it up with. */
const HEAP_CAP = /heap cap (\d+) MB reached/u;

/**
 * The result of a child that hands its answer over in a file: only exit 0 is an answer. A child out of heap, in its own process or in a thread of it, is named by
 * its heap and the setting that raises it, without the native stack V8 writes; any other exit by its last lines.
 */
export function answeredNode(result: HeavyNodeResult, label: string): HeavyNodeResult {
  const incomplete = (why: string): Error => Object.assign(new Error(`${label} did not complete: ${why}`), { code: 'HFS_NODE_INCOMPLETE' });
  if (result.status !== 0 && HEAP_EXHAUSTED.test(result.stderr)) {
    const cap = HEAP_CAP.exec(result.stderr)?.[1];
    throw incomplete(`it ran out of its JavaScript heap${cap === undefined ? '' : ` of ${cap} MB`}, so nothing was judged. NODE_OPTIONS=--max-old-space-size=<MiB> sets another`);
  }
  const ran = completedNode(result, label);
  if (ran.status !== 0) throw incomplete(`exit ${String(ran.status)}: ${ran.stderr.trim().split('\n').slice(-5).join(' | ')}`);
  return ran;
}

/** Runs `node <args>`; options (cwd, env, timeout, input, maxBuffer, stdio) pass through. */
export const runNode = (args: readonly string[], options: SpawnSyncOptions = {}): SpawnSyncReturns<string> => nodeSpawn(args, options);
