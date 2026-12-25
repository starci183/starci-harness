// schedule.mts - the plan of `starci app check` (contexts/lane/app-check/run.yaml): the steps of the run, what each waits for and its priority, declared once below.
// `app check` is an orchestrator: it hands this plan to the CLI (steps.mts), which starts every step as soon as the steps it is `after` have ended, whatever they came to, so a
// red family never stops another and one run reports every finding. Each step is a judge: it reads and decides, and every child it needs (a tsc program, an ESLint chunk, the jest
// run, a build step, the boot proof) is a CLI command it asks for, all it needs at once. How many children run together, and what a waiting row of another check may take first,
// is the one pool's of the host to decide; the priority only orders the children of this run. The records each step writes stay its family's own folders (one writer each); the
// fingerprint is taken once before the steps, the flush once after, and what the steps found is folded in the order of this list, whatever order they ended in.
import { HEAVY_MEASURED, childrenInTurn, isDeferred, isMeasured, judgedRun, type HeavyNodeRun, type HeavyRunFacts } from '../runtime/scripts/api/node/run-node.mjs';
import type { JudgeStep, More, Orchestrate } from '../runtime/scripts/api/node/plan.mjs';
import { commandRunOf, nodeRunOf, type CommandRun } from './steps.mjs';

/** A step of the run: a family, a part of one, or a part of the run that reads the results of others. */
export type StepId = 'prepare' | 'test' | 'types' | 'lint' | 'wiring' | 'analyses' | 'hfs' | 'format' | 'db' | 'checks' | 'audit' | 'coverage' | 'sonar' | 'ratchet' | 'build' | 'sonar-scan' | 'uiaudit';

/** One step: what must have ended before it starts, and the place of its children in the queue. */
export interface StepSpec {
  readonly id: StepId;
  readonly after: readonly StepId[];
  /** Of the children this run has waiting, those of the step with the highest priority are admitted first: the unit run, then lint, the analyses, tsc, the rest. */
  readonly priority: number;
  /** Where the step's results live, app-relative (the committed cache folders) or the host folder it uses. */
  readonly cache: string;
}

/** What reads the sources, the generated code and the built packages: a step that writes any of them in place comes after all of these. */
const READERS = ['test', 'types', 'lint', 'wiring', 'analyses', 'hfs', 'ratchet'] as const;

/**
 * The steps of `app check` with what each waits for and its priority. A step waits only for what it reads or would disturb:
 *   - prepare writes the generated code and the built packages that every reader of the sources sees: before all of them, and none of them writes any.
 *   - coverage (CI's coverage step) and sonar (the baselines) read the coverage the test family merged: after test.
 *   - ratchet reads the lint records of this run: after lint.
 *   - hfs reads the answers of the analyses, and leaves out what the blocking lint of this run reports itself: after both. The analyses need no lint, so they run beside it.
 *   - build runs CI's typecheck script (build:modules, then codegen, then tsc), `build:be` and each `build fe`, which rewrite the generated code and the packages' dist in place:
 *     after every reader of them.
 *   - checks (the project's own commands) reads the lint coverage of packages/, may read or build anything, and keeps its verdicts in the folder build writes: after the readers and build.
 *   - sonar-scan uploads the findings and the lint report of every step but the ratchet and runs only when they are green: after all of them.
 */
export const CHECK_GRAPH: readonly StepSpec[] = [
  { id: 'prepare', after: [], priority: 100, cache: 'tool cache codegen, built-packages (stamps)' },
  { id: 'test', after: ['prepare'], priority: 90, cache: '.starcistacks/cache/test-coverage' },
  { id: 'types', after: ['prepare'], priority: 60, cache: '.starcistacks/cache/check/types' },
  { id: 'lint', after: ['prepare'], priority: 80, cache: '.starcistacks/cache/lint' },
  { id: 'wiring', after: ['prepare'], priority: 50, cache: '.starcistacks/cache/check/wiring' },
  { id: 'analyses', after: ['prepare'], priority: 70, cache: '.starcistacks/cache/check/hfs' },
  { id: 'hfs', after: ['prepare', 'analyses', 'lint'], priority: 70, cache: '.starcistacks/cache/check/hfs, check/secrets' },
  { id: 'format', after: [], priority: 40, cache: '.starcistacks/cache/check/format' },
  { id: 'db', after: [], priority: 35, cache: 'tool cache local-records/check/db (keyed on the merge-base with origin/main: machine-local)' },
  { id: 'checks', after: ['prepare', ...READERS, 'build'], priority: 33, cache: 'none (never cached unless the check declares reads: a project check reads what it reads; one that declares reads and refs is a machine-local record keyed on them, tool cache local-records/check/build)' },
  { id: 'uiaudit', after: [], priority: 34, cache: 'none (diff-only over the screens the diff touches; stores nothing)' },
  { id: 'audit', after: [], priority: 30, cache: 'none (never cached)' },
  { id: 'coverage', after: ['test'], priority: 25, cache: 'none (reads the merged lcov)' },
  { id: 'sonar', after: ['test'], priority: 20, cache: '.starcistacks/cache/sonar-baseline, codecov-baseline' },
  { id: 'ratchet', after: ['prepare', 'lint'], priority: 15, cache: 'none (reads the lint records)' },
  { id: 'build', after: ['prepare', ...READERS], priority: 45, cache: 'tool cache build-cache' },
  { id: 'sonar-scan', after: ['prepare', 'test', 'types', 'lint', 'wiring', 'analyses', 'hfs', 'format', 'db', 'checks', 'uiaudit', 'audit', 'coverage', 'sonar', 'build'], priority: 10, cache: 'tool cache sonar-scan' },
];

/** The steps that read what `prepare` makes: it runs wherever one of them does. */
export const READS_PREPARED: ReadonlySet<StepId> = new Set(CHECK_GRAPH.filter((spec) => spec.after.includes('prepare') && spec.id !== 'sonar-scan').map((spec) => spec.id));

/** The time a run reads: real, or a spec's. */
export interface Clock {
  now(): number;
}

/** The wall clock. */
export const realClock: Clock = { now: () => Date.now() };

/** One child of a step that ran: when it was asked for, when it started and ended, and what it took. Between asking and starting it waited in the queue of the host. */
interface Child {
  readonly asked: number;
  readonly start: number;
  readonly end: number;
  readonly peakMb: number | undefined;
}

/** What one step measured of its children: when each ran, its measured RAM peak, the workers a test run was given and the children that were only measured. */
export interface StepMeter {
  readonly children: readonly Child[];
  /** The labels of the children whose run only took their figure: they reached no verdict, so neither does the step. */
  readonly measured: readonly string[];
  /** The most workers a test child of the step was given. */
  workers(): number | undefined;
}

interface MutableMeter extends StepMeter {
  readonly measured: string[];
  /** Books a child that ended: at the times its run names, else from when it was asked for to now. */
  ended(run: HeavyRunFacts & { readonly peakMb?: number | undefined }, label: string, asked: number, now: number, test: boolean): void;
}

function createMeter(): MutableMeter {
  const children: Child[] = [];
  const measured: string[] = [];
  let workers: number | undefined;
  return {
    children,
    measured,
    workers: () => workers,
    ended(run, label, asked, now, test) {
      children.push({ asked, start: run.startedAt ?? asked, end: run.endedAt ?? now, peakMb: run.peakMb });
      if (run.state === 'measured') measured.push(label);
      if (test && run.workers !== undefined) workers = Math.max(workers ?? 0, run.workers);
    },
  };
}

/** The most RAM the step's children held at once: their measured peaks summed over the children that ran at the same time. Undefined when none was measured. */
export function peakOf(meter: Pick<StepMeter, 'children'>): number | undefined {
  const measured = meter.children.filter((child) => child.peakMb !== undefined);
  if (measured.length === 0) return undefined;
  let best = 0;
  for (const child of measured) {
    const at = child.start;
    const sum = measured.filter((other) => other.start <= at && other.end > at).reduce((total, other) => total + (other.peakMb ?? 0), 0);
    best = Math.max(best, sum);
  }
  return Math.round(best);
}

/** The most children of the step that ran at once. */
export function concurrencyOf(meter: Pick<StepMeter, 'children'>): number {
  let best = 0;
  for (const child of meter.children) {
    const at = child.start;
    best = Math.max(best, meter.children.filter((other) => other.start <= at && other.end > at).length);
  }
  return best;
}

/** The time the spans cover together, each moment once. */
function covered(spans: readonly (readonly [number, number])[]): number {
  let total = 0;
  let until = Number.NEGATIVE_INFINITY;
  for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
    total += Math.max(0, to - Math.max(from, until));
    until = Math.max(until, to);
  }
  return total;
}

/** How long the step only waited for the queue of the host: it had asked for children and none of them ran. */
export const waitedOf = (meter: Pick<StepMeter, 'children'>): number => covered(meter.children.map((child) => [child.asked, child.end])) - covered(meter.children.map((child) => [child.start, child.end]));

/** What a step's body is handed: the metered seams its children go through, and the steps it came after that reached no verdict. */
export interface StepContext {
  readonly execute: HeavyNodeRun;
  readonly run: CommandRun;
  readonly unjudged: readonly StepId[];
  /** Throws the error of a step this one reads the answer of, when that step reached none: without it there is nothing to judge. */
  require(id: StepId): void;
}

/** What a step found that turns the run red: none is green. A step whose findings another one reports names them there. */
export interface StepVerdict { readonly findings: readonly unknown[] }

/** A step's body: it judges, keeps its own answer for the report and says what of it is red. A throw is no verdict: a child that did not complete, a crash. */
export type StepBody = (context: StepContext) => Promise<StepVerdict>;

/** One step as it ran. */
export interface StepRun {
  readonly id: StepId;
  readonly startedAt: number;
  readonly endedAt: number;
  /** `done` whatever the verdict of its findings; `failed` when it reached none: its body threw, or a child of it was only measured (`error`). */
  readonly status: 'done' | 'failed';
  readonly error?: unknown;
  readonly meter: StepMeter;
}

/** What makes a plan: the bodies of the selected steps (a step with no body is not selected, and none waits for it) and the clock. */
export interface PlanInput {
  readonly bodies: ReadonlyMap<StepId, StepBody>;
  readonly clock?: Clock | undefined;
}

/** The seams of one step on the steps it may ask for: its meter books what ran when it ended, and a child that was only measured is refused to the step (`judgedRun`). */
function seamsOf(more: More, meter: MutableMeter, clock: Clock): Pick<StepContext, 'execute' | 'run'> {
  const metered = <Q extends { readonly label: string; readonly kind: string }, R extends HeavyRunFacts & { readonly peakMb?: number | undefined }>(ask: (request: Q) => Promise<R>) => async (request: Q): Promise<R> => {
    const asked = clock.now();
    const result = await ask(request);
    meter.ended(result, request.label, asked, clock.now(), request.kind === 'test');
    return judgedRun(result, request.label);
  };
  return { execute: metered(nodeRunOf(more)), run: metered(commandRunOf(more)) };
}

/** The plan of the selected steps, and how each ran once the orchestrator has ended it. A step one of whose children was only measured is failed whatever its body answered, so it can never read as green. */
export function checkPlan(input: PlanInput): { readonly steps: readonly JudgeStep[]; readonly ended: ReadonlyMap<StepId, StepRun> } {
  const clock = input.clock ?? realClock;
  const ended = new Map<StepId, StepRun>();
  const steps = CHECK_GRAPH.filter((spec) => input.bodies.has(spec.id)).map((spec): JudgeStep => {
    const after = spec.after.filter((id) => input.bodies.has(id));
    const require = (id: StepId): void => { const run = ended.get(id); if (run?.status === 'failed') throw run.error; };
    const judge = async (more: More): Promise<unknown> => {
      const meter = createMeter();
      const startedAt = clock.now();
      const end = (status: StepRun['status'], error?: unknown): void => { ended.set(spec.id, { id: spec.id, startedAt, endedAt: clock.now(), status, error, meter }); };
      try {
        const { findings } = await (input.bodies.get(spec.id) as StepBody)({ ...seamsOf(more, meter, clock), unjudged: after.filter((id) => ended.get(id)?.status !== 'done'), require });
        if (meter.measured.length > 0) throw Object.assign(new Error(`${meter.measured.join(', ')}: only measured (--smoke), so the ${spec.id} step reached no verdict`), { code: HEAVY_MEASURED });
        end('done');
        // Said even when it is green: a linter that split a chunk its heap could not hold has a failed child behind a clean verdict.
        return { ok: findings.length === 0, findings };
      } catch (error) {
        end('failed', error);
        throw error;
      }
    };
    return { id: spec.id, after, priority: spec.priority, judge };
  });
  return { steps, ended };
}

/** A step that threw, told once: `readers` are the steps that read its answer and ended with its error. */
export interface BrokenStep {
  readonly id: StepId;
  readonly error: unknown;
  readonly readers: readonly StepId[];
}

/** The steps that threw, in graph order. A step that ended with the very error of an earlier one only waited for its answer: it is a reader of that step and no broken one. */
export function brokenSteps(runs: readonly StepRun[]): BrokenStep[] {
  const byError = new Map<unknown, StepId[]>();
  for (const run of runs) if (run.status === 'failed') byError.set(run.error, [...(byError.get(run.error) ?? []), run.id]);
  return [...byError].map(([error, [id, ...readers]]) => ({ id: id as StepId, error, readers }));
}

/** Whether the host left the run without a verdict: the queue refused a child, or it was only measured. No finding can stand for that. */
export const endsRun = (error: unknown): boolean => isDeferred(error) || isMeasured(error);

/** What one part of a step answers. */
interface PartAnswer { readonly findings: readonly unknown[]; readonly lines: readonly string[] }

/** The parts of a step that run one after another. One that throws is kept in `broken` with its name, and the others keep what they found; what the host ends stays with `childrenInTurn`. */
export function partsInTurn(): { of<R extends PartAnswer>(name: string, part: () => Promise<R>): Promise<R | { findings: never[]; lines: never[] } | undefined>; readonly broken: readonly { readonly name: string; readonly error: unknown }[]; end(): void } {
  const children = childrenInTurn();
  const broken: { name: string; error: unknown }[] = [];
  return {
    broken,
    end: () => { children.end(); },
    of: (name, part) => children.of(async () => {
      try { return await part(); } catch (error) {
        if (endsRun(error)) throw error;
        broken.push({ name, error });
        return { findings: [], lines: [] };
      }
    }),
  };
}

/**
 * Hands the plan to the orchestrator and gives how each step ran, in graph order, once every one has ended. A step that threw is among them with its error (`brokenSteps`), so
 * what the others found is still told. Only the host ends the run: when the queue refused a child or one was only measured it throws, a refusal of the queue before any other
 * error, a child that was only measured after every other.
 */
export async function runPlan(orchestrate: Orchestrate, input: PlanInput): Promise<StepRun[]> {
  const { steps, ended } = checkPlan(input);
  if (steps.length === 0) return [];
  const results = await orchestrate(steps);
  const lost = results.find((result) => !ended.has(result.id as StepId));
  if (lost !== undefined) throw new Error(`the ${lost.id} step did not run: ${lost.reason ?? lost.state}`);
  const runs = CHECK_GRAPH.flatMap((spec) => ended.get(spec.id) ?? []);
  const priority = new Map(CHECK_GRAPH.map((spec) => [spec.id, spec.priority]));
  const failed = runs.filter((run) => run.status === 'failed').sort((a, b) => (priority.get(b.id) ?? 0) - (priority.get(a.id) ?? 0));
  if (!failed.some((run) => endsRun(run.error))) return runs;
  throw (failed.find((run) => isDeferred(run.error)) ?? failed.find((run) => !isMeasured(run.error)) ?? failed[0])?.error;
}

/** One row of the steps table: what a step took and where its results live. */
export interface StepRow {
  readonly step: StepId;
  /** What it took: its time from start to end less `waited`. Steps overlap, so the rows add up to more than the run. */
  readonly seconds: number;
  /** How long it only waited for the queue of the host. */
  readonly waited: number;
  /** The measured RAM peak of its children at once, MB; null when it ran no child or none was measured. */
  readonly peakMb: number | null;
  /** Its parallelism: a test run's workers, else the children it ran at once (0: in-process only). */
  readonly workers: number | null;
  readonly children: number;
  readonly reused: number | null;
  readonly checked: number | null;
  readonly cache: string;
}

/** The table row of a step that ran, with the counts its family reported (`counts`, undefined for a step that reports none). */
export function stepRow(run: StepRun, counts: { reused: number; checked: number } | undefined): StepRow {
  const waited = waitedOf(run.meter);
  const tenths = (ms: number): number => Math.round(ms / 100) / 10;
  return {
    step: run.id,
    seconds: tenths(run.endedAt - run.startedAt - waited),
    waited: tenths(waited),
    peakMb: peakOf(run.meter) ?? null,
    workers: run.meter.workers() ?? null,
    children: concurrencyOf(run.meter),
    reused: counts?.reused ?? null,
    checked: counts?.checked ?? null,
    cache: CHECK_GRAPH.find((spec) => spec.id === run.id)?.cache ?? '',
  };
}

const gbOf = (mb: number): string => `${(mb / 1024).toFixed(1)} GB`;

/** The steps table of the human report: one line per step with the time it took, its wait for the host, RAM peak, parallelism, reused and checked counts and its cache. */
export function formatStepRows(rows: readonly StepRow[], elapsed: (ms: number) => string): string[] {
  if (rows.length === 0) return [];
  const cells = rows.map((row) => [
    row.step,
    elapsed(row.seconds * 1000),
    row.waited === 0 ? '-' : elapsed(row.waited * 1000),
    row.peakMb === null ? '-' : gbOf(row.peakMb),
    row.workers !== null ? `${String(row.workers)} workers` : row.children === 0 ? 'in-process' : `${String(row.children)} at once`,
    row.reused === null ? '-' : `${String(row.reused)}/${String(row.checked ?? 0)}`,
    row.cache,
  ]);
  const head = ['step', 'took', 'waited', 'RAM peak', 'parallel', 'reused/checked', 'cache'];
  const widths = head.map((title, at) => Math.max(title.length, ...cells.map((cell) => (cell[at] ?? '').length)));
  const line = (cell: readonly string[]): string => `    ${cell.map((text, at) => (at === cell.length - 1 ? text : text.padEnd(widths[at] ?? 0))).join('  ')}`.trimEnd();
  return ['  steps:', line(head), ...cells.map(line)];
}
