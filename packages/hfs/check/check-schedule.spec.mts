// The plan of `app check` (check/schedule.mts) on a fake pool and a fake clock: what waits for what, steps that wait for nothing run together, what the steps found comes back in
// graph order whatever order they ended in, the children a step asks for at once are held by the pool, the wait for a turn is no work of a step, and a red step or one
// that threw stops no other.
import assert from 'node:assert/strict';
import test from 'node:test';
import { brokenSteps, CHECK_GRAPH, checkPlan, partsInTurn, runPlan, stepRow, waitedOf, type Clock, type StepBody, type StepContext, type StepId, type StepRun } from './schedule.mjs';
import type { PlanStep } from '../runtime/scripts/api/node/plan.mjs';
import { allChildren, type HeavyNodeRequest } from '../runtime/scripts/api/node/run-node.mjs';
import { orchestrateWith, outcomeStep } from '../test/fixtures/orchestrate.mts';

type FakeClock = Clock & { sleep(ms: number): Promise<void>; drive<T>(work: Promise<T>): Promise<T> };

/** A clock whose time moves only when every task waits: the driver jumps to the next timer. */
function fakeClock(): FakeClock {
  let now = 0;
  const timers: { at: number; resolve: () => void }[] = [];
  const settle = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve); });
  return {
    now: () => now,
    sleep: (ms) => new Promise((resolve) => { timers.push({ at: now + ms, resolve }); }),
    async drive(work) {
      let done = false;
      const result = work.finally(() => { done = true; });
      // It is awaited only when the clock has run out; until then a rejection is held, not unhandled.
      result.catch(() => undefined);
      while (!done) {
        for (let turn = 0; turn < 5; turn += 1) await settle();
        if (done) break;
        timers.sort((a, b) => a.at - b.at);
        const next = timers.shift();
        if (next === undefined) continue;
        now = Math.max(now, next.at);
        next.resolve();
      }
      return result;
    },
  };
}

interface Ran { readonly label: string; readonly start: number; end: number; readonly priority: number | undefined }

/** A pool that runs `slots` children at once, the waiting ones by the priority of their step, each for `durations[label]` of fake time (1000 without one). */
function fakePool(clock: FakeClock, slots: number, durations: Readonly<Record<string, number>>) {
  const ran: Ran[] = [];
  const started: PlanStep[] = [];
  const waiting: { priority: number; go: () => void }[] = [];
  let running = 0;
  const serve = (): void => {
    waiting.sort((a, b) => b.priority - a.priority);
    while (running < slots && waiting.length > 0) { running += 1; waiting.shift()?.go(); }
  };
  const orchestrate = orchestrateWith(async (step) => {
    const label = step.id;
    // The turns are dealt once everything asked for at this moment waits.
    await new Promise<void>((resolve) => { waiting.push({ priority: step.priority ?? 0, go: resolve }); setImmediate(serve); });
    const entry: Ran = { label, start: clock.now(), end: -1, priority: step.priority };
    ran.push(entry);
    await clock.sleep(durations[label] ?? 1000);
    entry.end = clock.now();
    running -= 1;
    serve();
    return outcomeStep(label, { status: 0, signal: null, stdout: '', stderr: '', state: 'passed', startedAt: entry.start, endedAt: entry.end });
  }, started);
  return { ran, started, orchestrate };
}

const GREEN = { findings: [] };
const ask = (context: StepContext, label: string, kind: HeavyNodeRequest['kind'] = 'tsc') => context.execute({ kind, label, args: ['tool.mjs'], cwd: '.', env: {}, maxBuffer: 1 });
/** A step that runs one child labelled with the step's id. */
const child = (label: string): StepBody => async (context) => { await ask(context, label); return GREEN; };
const nothing: StepBody = async () => GREEN;
const bodiesOf = (entries: Partial<Record<StepId, StepBody>>): Map<StepId, StepBody> => new Map(Object.entries(entries) as [StepId, StepBody][]);
const byId = (runs: readonly StepRun[], id: StepId): StepRun => runs.find((run) => run.id === id) as StepRun;

/** Every step `id` waits for, directly or through another. */
const before = (id: StepId): Set<StepId> => {
  const seen = new Set<StepId>();
  const walk = (at: StepId): void => { for (const next of CHECK_GRAPH.find((spec) => spec.id === at)?.after ?? []) if (!seen.has(next)) { seen.add(next); walk(next); } };
  walk(id);
  return seen;
};

void test('a step waits for what it reads and for what it would disturb, and for nothing else', () => {
  const readers: StepId[] = ['test', 'types', 'oxlint', 'lint', 'hfs', 'ratchet'];
  for (const reader of readers) assert.ok(before(reader).has('prepare'), `${reader} reads the generated code and the built packages`);
  for (const reader of readers) assert.ok(before('checks').has(reader), `checks may rewrite what ${reader} reads`);
  for (const id of ['build', 'wiring']) assert.ok(!CHECK_GRAPH.some((spec) => spec.id === id));
  assert.deepEqual([...before('coverage')].sort(), ['prepare', 'test'], 'coverage reads the lcov of the unit run');
  assert.deepEqual([...before('sonar')].sort(), ['prepare', 'test'], 'so do the baselines');
  for (const id of ['test', 'types', 'oxlint', 'lint', 'hfs'] as const) assert.deepEqual([...before(id)], ['prepare'], `${id} runs beside the others`);
  for (const id of ['format', 'audit', 'prepare'] as const) assert.equal(before(id).size, 0, `${id} waits for nothing`);
  assert.deepEqual([...before('sonar-scan')].sort(), CHECK_GRAPH.map((spec) => spec.id).filter((id) => id !== 'sonar-scan').sort(), 'the scan is last');
  for (const spec of CHECK_GRAPH) {
    assert.ok(!before(spec.id).has(spec.id), `${spec.id} does not wait for itself`);
    // `after` names a step even when another one stands between them: a run may select one without the other.
    if (spec.id !== 'coverage' && spec.id !== 'sonar' && spec.id !== 'sonar-scan') assert.deepEqual([...before(spec.id)].filter((id) => !spec.after.includes(id)), [], `${spec.id} names every step it waits for`);
  }
});

void test('steps that wait for nothing run together, and the runs come back in graph order whatever order they ended in', async () => {
  const clock = fakeClock();
  const pool = fakePool(clock, 10, { test: 60_000, types: 5_000, lint: 20_000, hfs: 30_000, checks: 4_000 });
  const bodies = bodiesOf({ checks: child('checks'), hfs: child('hfs'), lint: child('lint'), types: child('types'), test: child('test'), prepare: child('prepare') });
  const runs = await clock.drive(runPlan(pool.orchestrate, { bodies, clock }));
  assert.deepEqual(runs.map((run) => run.id), ['prepare', 'test', 'types', 'lint', 'hfs', 'checks']);
  const at = Object.fromEntries(pool.ran.map((entry) => [entry.label, [entry.start, entry.end]]));
  assert.deepEqual(at, { prepare: [0, 1000], test: [1000, 61_000], types: [1000, 6_000], lint: [1000, 21_000], hfs: [1000, 31_000], checks: [61_000, 65_000] });
});

void test('the children of the more important step start first when one runs at a time', async () => {
  const clock = fakeClock();
  const pool = fakePool(clock, 1, {});
  await clock.drive(runPlan(pool.orchestrate, { bodies: bodiesOf({ format: nothing, types: child('types'), hfs: child('hfs'), lint: child('lint'), test: child('test') }), clock }));
  assert.deepEqual(pool.ran.map((entry) => entry.label), ['test', 'lint', 'hfs', 'types']);
});

void test('a step that is not selected is no step of the plan, and none waits for it', () => {
  const { steps } = checkPlan({ bodies: bodiesOf({ hfs: nothing, checks: nothing }) });
  assert.deepEqual(steps.map((step) => [step.id, step.after]), [['hfs', []], ['checks', ['hfs']]]);
});

void test("the children a step asks for at once are all held by the pool, and the wait of those that have no turn yet is no work of the step", async () => {
  const parts = Array.from({ length: 10 }, (_unused, index) => index);
  const clock = fakeClock();
  const pool = fakePool(clock, 3, { other: 2_500 });
  const bodies = bodiesOf({
    test: async (context) => { await Promise.all([0, 1, 2].map(() => ask(context, 'other', 'test'))); return GREEN; },
    lint: async (context) => {
      await clock.sleep(500);
      const answers = allChildren(parts.map((index) => () => ask(context, `chunk ${String(index)}`, 'eslint')));
      await new Promise((resolve) => { setImmediate(resolve); });
      assert.equal(pool.started.filter((step) => step.id.startsWith('chunk')).length, 10, 'every child is asked for before any ended');
      await answers;
      return GREEN;
    },
  });
  const runs = await clock.drive(runPlan(pool.orchestrate, { bodies, clock }));
  const chunks = pool.ran.filter((entry) => entry.label.startsWith('chunk'));
  assert.deepEqual(chunks.map((entry) => entry.start), [2500, 2500, 2500, 3500, 3500, 3500, 4500, 4500, 4500, 5500], 'three at a time');
  const lint = byId(runs, 'lint');
  assert.equal(waitedOf(lint.meter), 2_000, 'from asking at 500 to the first start at 2500');
  const row = stepRow(lint, 2);
  assert.deepEqual([row.seconds, row.waited, row.children, row.checked], [4.5, 2, 3, 2], 'half a second of its own and four of its children');
});

void test('children that end in any order are answered in list order, and a failure is thrown only when every child has ended', async () => {
  const clock = fakeClock();
  const ended: number[] = [];
  const child = (at: number, fail?: Error) => async (): Promise<number> => { await clock.sleep((5 - at) * 100); ended.push(at); if (fail !== undefined) throw fail; return at; };
  assert.deepEqual(await clock.drive(allChildren([0, 1, 2, 3].map((at) => child(at)))), [0, 1, 2, 3]);
  assert.deepEqual(ended, [3, 2, 1, 0]);
  ended.length = 0;
  const broken = new Error('broken');
  const endingOf = (children: (() => Promise<number>)[]): Promise<unknown> => clock.drive(allChildren(children).then(() => undefined, (error: unknown) => error));
  assert.equal(await endingOf([child(0, broken), child(1), child(2, new Error('later'))]), broken, 'the first in list order, which ended last');
  assert.deepEqual(ended, [2, 1, 0], 'none is left running');
});

void test('a part of a step that throws is kept by its name and the parts beside it keep their findings', async () => {
  const parts = partsInTurn();
  const thrown = new Error('Unexpected end of JSON input');
  const good = async (): Promise<{ findings: string[]; lines: string[] }> => ({ findings: ['a'], lines: ['said'] });
  assert.deepEqual(await parts.of('project checks', good), { findings: ['a'], lines: ['said'] });
  assert.deepEqual(await parts.of('distribution', async () => { throw thrown; }), { findings: [], lines: [] });
  assert.deepEqual(await parts.of('boot entries', good), { findings: ['a'], lines: ['said'] });
  assert.deepEqual(parts.broken, [{ name: 'distribution', error: thrown }]);
});

void test('a red step says so with its findings and stops no other; a green one says so whatever its children did', async () => {
  const clock = fakeClock();
  const pool = fakePool(clock, 10, {});
  const bodies = bodiesOf({ lint: async () => ({ findings: [{ rule: 'no-var' }] }), hfs: nothing, checks: child('checks') });
  const { steps, ended } = checkPlan({ bodies, clock });
  const results = await clock.drive(pool.orchestrate(steps));
  assert.deepEqual(results.map((result) => [result.id, result.state, result.output]), [
    ['lint', 'failed', { ok: false, findings: [{ rule: 'no-var' }] }], ['hfs', 'passed', { ok: true, findings: [] }], ['checks', 'passed', { ok: true, findings: [] }],
  ]);
  assert.deepEqual([...ended.values()].map((run) => run.status), ['done', 'done', 'done'], 'a red verdict is a verdict');
});

void test('a step that threw stands among the runs with its error, whatever order they ended in', async () => {
  const lintError = new Error('eslint did not complete');
  const typesError = new Error('tsc did not complete');
  const endingOf = async (lint: [number, Error], types: [number, Error]): Promise<StepRun[]> => {
    const clock = fakeClock();
    const pool = fakePool(clock, 10, { checks: 9_000 });
    const failing = ([ms, error]: [number, Error]): StepBody => async () => { await clock.sleep(ms); throw error; };
    const ending = await clock.drive(runPlan(pool.orchestrate, { bodies: bodiesOf({ lint: failing(lint), types: failing(types), checks: child('checks') }), clock }));
    assert.equal(pool.ran.length, 1, 'checks, after the failed steps, still ran');
    return ending;
  };
  for (const [lintAt, typesAt] of [[10, 20], [20, 10]] as const) {
    const runs = await endingOf([lintAt, lintError], [typesAt, typesError]);
    assert.deepEqual(brokenSteps(runs).map(({ id, error }) => [id, error]).sort(([a], [b]) => String(a).localeCompare(String(b))), [['lint', lintError], ['types', typesError]]);
    assert.equal(runs.find((run) => run.id === 'checks')?.status, 'done');
  }
});

void test('a step that reads the answer of another ends with the error of that one when it reached none', async () => {
  const clock = fakeClock();
  const broken = new Error('the generation did not complete');
  const bodies = bodiesOf({ prepare: async () => { throw broken; }, hfs: async (context) => { context.require('prepare'); return GREEN; }, lint: nothing });
  const { steps, ended } = checkPlan({ bodies, clock });
  await clock.drive(fakePool(clock, 1, {}).orchestrate(steps));
  assert.equal(ended.get('hfs')?.error, broken);
  assert.deepEqual(brokenSteps([...ended.values()]), [{ id: 'prepare', error: broken, readers: ['hfs'] }], 'told once, with the step that read it');
  assert.equal(ended.get('lint')?.status, 'done');
});

void test('a step the orchestrator never started leaves the run without a verdict', async () => {
  const run = runPlan(async (steps) => steps.map((step) => ({ id: step.id, state: 'stopped', output: undefined, reason: 'interrupted' })), { bodies: bodiesOf({ lint: nothing }) });
  await assert.rejects(run, /the lint step did not run: interrupted/u);
});
