// converge.mts - observes whether a stack deploy has converged: desired versus running replicas, the update state of every service and
// failed or rejected tasks of the NEW service spec created since the deploy began (`docker stack deploy --detach` returns before any of this is
// true). The old tasks still restarting while a rolling update replaces them carry the previous spec: their failures are not the deploy's, so a
// task counts only when its spec equals the service's current task template (docker's filled-in defaults aside). The update must also have reached `completed`.
// A job service (`deploy.mode: replicated-job`) has converged once its current spec completed; it runs no replica.
// Two consecutive agreeing observations are required, so a task that starts and immediately exits is caught by the second look.
// Read-only: every call is a docker query. Time comes from ctx.now(), waits from ctx.sleep(), tools through ctx.spawn.
import { repeatInOrder } from '../runtime/scripts/lib/in-order.mjs';
import type { DeployConfig } from './config.mjs';
import { lines as splitLines, toolOutput } from './context.mjs';
import type { StackContext } from './context.mjs';
import { refusal } from './errors.mjs';
import type { ActionResult } from './remote.mjs';

type Ctx = Pick<StackContext, 'spawn' | 'now' | 'sleep'>;

/** One look at the stack: what is still pending, what failed, and the services seen. */
interface Observation { pending: string[]; failed: string[]; services: string[] }

const POLL_MS = 5000;
const TAB = String.fromCodePoint(9);
// The spec is JSON (it never holds a raw tab), so it is split off at the last tab; the error text before it may hold anything.
const TASK_FORMAT = `{{.DesiredState}}|{{.Status.State}}|{{.Status.Timestamp}}|{{.Status.Err}}${TAB}{{json .Spec}}`;

const docker = (ctx: Pick<StackContext, 'spawn'>, args: string[]): string => toolOutput(ctx, 'docker', args);

/** The JSON text with object keys sorted at every depth, so two equal specs compare equal whatever the key order. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

/** What `docker service inspect` writes into a template that left the field out (docker fills its defaults in there); `inspect --type task` never does. */
const FILLED: Readonly<Record<string, unknown>> = { Condition: 'any', Delay: 5_000_000_000, Runtime: 'container', StopGracePeriod: 10_000_000_000 };

/** True for a value that says nothing: null, an empty text, list or object, zero, false, or an object of only such values. */
function saysNothing(value: unknown): boolean {
  if (value !== null && typeof value === 'object') return Object.values(value).every(saysNothing);
  return !value;
}

/** Whether a task's spec is the service's template: equal at every depth, but for the defaults docker filled into the template alone. */
function matches(task: unknown, template: unknown): boolean {
  if (![task, template].every((side) => side !== null && typeof side === 'object' && !Array.isArray(side))) return canonical(task) === canonical(template);
  const [held, wanted] = [task as Record<string, unknown>, template as Record<string, unknown>];
  return Object.keys(held).every((key) => Object.hasOwn(wanted, key))
    && Object.entries(wanted).every(([key, value]) => (Object.hasOwn(held, key) ? matches(held[key], value) : saysNothing(value) || FILLED[key] === value));
}

function sameSpec(taskSpec: string, template: unknown): boolean {
  try {
    return template === undefined || matches(JSON.parse(taskSpec), template);
  } catch {
    return true;
  }
}

/** Failed or rejected tasks of the current spec created since the deploy began, how many tasks run as desired, and how many tasks of the current spec completed. */
function readTasks(ctx: Ctx, name: string, sinceMs: number, template: unknown): { running: number; completed: number; failed: string[] } {
  const ids = splitLines(docker(ctx, ['service', 'ps', name, '--no-trunc', '-q']));
  const rows = ids.length === 0 ? [] : splitLines(docker(ctx, ['inspect', '--type', 'task', '--format', TASK_FORMAT, ...ids]));
  const out: { running: number; completed: number; failed: string[] } = { running: 0, completed: 0, failed: [] };
  for (const row of rows) {
    const cut = row.lastIndexOf(TAB);
    const [wanted, state, timestamp, ...rest] = (cut < 0 ? row : row.slice(0, cut)).split('|');
    if (wanted === 'running' && state === 'running') out.running += 1;
    const current = cut < 0 || sameSpec(row.slice(cut + 1), template);
    if (state === 'complete' && current) out.completed += 1;
    if ((state === 'failed' || state === 'rejected') && current && Date.parse(timestamp ?? '') >= sinceMs) out.failed.push(`${name}: task ${state}: ${rest.join('|')}`);
  }
  return out;
}

/**
 * One service: { pending, failed } lines. A rolled back or paused update since the deploy began fails it at once. A job service (`replicated-job`) has
 * converged once its current spec completed its `TotalCompletions` (an unchanged spec keeps the completion of its earlier run); a failed task of the
 * current spec fails it only when it was the last attempt Swarm makes (the restart policy retries the rest).
 */
function observeService(ctx: Ctx, name: string, sinceMs: number): { pending: string[]; failed: string[] } {
  // reason: `docker service inspect` output, parsed JSON read defensively below
  const inspect: any = JSON.parse(docker(ctx, ['service', 'inspect', name, '--format', '{{json .}}']));
  const taskTemplate = inspect.Spec?.TaskTemplate;
  const job = inspect.Spec?.Mode?.ReplicatedJob;
  if (job !== undefined) {
    const tasks = readTasks(ctx, name, sinceMs, taskTemplate);
    const wanted = Number(job.TotalCompletions ?? 1);
    if (tasks.completed >= wanted) return { pending: [], failed: [] };
    const policy = taskTemplate?.RestartPolicy ?? {};
    const retries = policy.Condition === 'none' ? 0 : Number(policy.MaxAttempts ?? 0);
    const exhausted = tasks.failed.length > 0 && (policy.Condition === 'none' || (retries > 0 && tasks.failed.length > retries));
    return { pending: exhausted ? [] : [`${name}: job ${tasks.completed}/${wanted} completed`], failed: exhausted ? tasks.failed : [] };
  }
  const desired = inspect.Spec?.Mode?.Replicated?.Replicas ?? 1;
  const update = inspect.UpdateStatus;
  const recentUpdate = Boolean(update) && (update.StartedAt ? Date.parse(update.StartedAt) : 0) >= sinceMs;
  if (recentUpdate && /rollback|paused/u.test(update.State)) return { pending: [], failed: [`${name}: update ${update.State}: ${update.Message ?? ''}`] };
  const pending = recentUpdate && update.State !== 'completed' ? [`${name}: update in progress (${update.State})`] : [];
  const tasks = readTasks(ctx, name, sinceMs, taskTemplate);
  if (tasks.running !== desired) pending.push(`${name}: ${tasks.running}/${desired} running`);
  return { pending, failed: tasks.failed };
}

/** One observation over every service of the stack: { ok, pending, failed, services }. */
function observe(ctx: Ctx, config: DeployConfig, sinceMs: number): Observation & { ok: boolean } {
  const services = splitLines(docker(ctx, ['service', 'ls', '--filter', `label=com.docker.stack.namespace=${config.stack}`, '--format', '{{.Name}}']));
  const result: Observation = { pending: services.length === 0 ? [`no service of stack ${config.stack} yet`] : [], failed: [], services };
  for (const name of services) {
    const found = observeService(ctx, name, sinceMs);
    result.pending.push(...found.pending);
    result.failed.push(...found.failed);
  }
  return { ...result, ok: result.pending.length === 0 && result.failed.length === 0 };
}

/** The observation, or a pending line when docker failed (a thrown docker error is never a crash). */
function tryObserve(ctx: Ctx, config: DeployConfig, sinceMs: number, previous: Observation): Observation & { ok: boolean } {
  try {
    return observe(ctx, config, sinceMs);
  } catch (error) {
    return { ok: false, pending: [String((error as Error).message)], failed: [], services: previous.services };
  }
}

const result = (ok: boolean, lines: string[], last: Observation): ActionResult => ({ ok, lines, data: { services: last.services, failed: last.failed, pending: last.pending } });

/**
 * Waits until the stack converged. `since` is the ISO instant the deploy began (required). Returns { ok, lines, data: { services, failed, pending } };
 * on failure the lines name the service and the Swarm task error text.
 */
export async function convergeStack(ctx: Ctx, config: DeployConfig, { since, timeoutSeconds = 600 }: { since?: string | undefined; timeoutSeconds?: number | undefined } = {}): Promise<ActionResult> {
  const sinceMs = Date.parse(since ?? '');
  if (Number.isNaN(sinceMs)) throw refusal('STACK_CONVERGE_SINCE', '--since must be an ISO instant such as 2026-01-31T10:00:00Z');
  const deadline = ctx.now() + timeoutSeconds * 1000;
  let last: Observation & { ok?: boolean } = { pending: ['not observed'], failed: [], services: [] };
  let stable = 0;
  const outcome = await repeatInOrder(async () => {
    if (ctx.now() >= deadline) return 'timeout';
    last = tryObserve(ctx, config, sinceMs, last);
    if (last.failed.length > 0) return 'failed';
    stable = last.ok ? stable + 1 : 0;
    if (stable >= 2) return 'converged';
    await ctx.sleep(POLL_MS);
    return undefined;
  });
  if (outcome === 'converged') return result(true, [`converge: ${last.services.join(', ')}: desired replicas running, no failed task`], last);
  const reasons = [...last.failed, ...last.pending].map((line) => `  ${line}`);
  return result(false, [`converge: ${last.failed.length > 0 ? 'FAILED' : 'TIMEOUT'}`, ...reasons], last);
}
