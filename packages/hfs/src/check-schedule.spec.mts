// The plan of `app check` (cache/schedule.mts) on a fake pool and a fake clock: what waits for what, steps that wait for nothing run together, what the steps found comes back in
// graph order whatever order they ended in, a side's ESLint children are asked for at once, the wait for the host is no work of a step, a step with a child that was only measured
// reaches no verdict, a red step or one that threw stops no other, and only a refusal of the host ends the run.
import assert from 'node:assert/strict';
import test from 'node:test';
import { brokenSteps, CHECK_GRAPH, checkPlan, partsInTurn, peakOf, runPlan, stepRow, waitedOf, type Clock, type StepBody, type StepContext, type StepId, type StepRun } from '../cache/schedule.mjs';
import type { PlanStep } from '../runtime/scripts/api/node/plan.mjs';
import { ESLINT_HEAP_ENV, eslintChildFiles, eslintParts } from '../lint/run.mjs';
import { MEMORY_PLAN_ENV } from '../runtime/scripts/api/node/memory-plan.mjs';
import { allChildren, isMeasured, type HeavyNodeRequest } from '../runtime/scripts/api/node/run-node.mjs';
import { orchestrateWith, outcomeStep } from './fixtures/orchestrate.mts';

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

/** A pool that runs `slots` children at once, the waiting ones by the priority of their step, each for `durations[label]` of fake time (1000 without one) and at 1000 MB. */
function fakePool(clock: FakeClock, slots: number, durations: Readonly<Record<string, number>>, measured: readonly string[] = []) {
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
    // Admission is decided once everything asked for at this moment is in the queue.
    await new Promise<void>((resolve) => { waiting.push({ priority: step.priority ?? 0, go: resolve }); setImmediate(serve); });
    const entry: Ran = { label, start: clock.now(), end: -1, priority: step.priority };
    ran.push(entry);
    await clock.sleep(durations[label] ?? 1000);
    entry.end = clock.now();
    running -= 1;
    serve();
    return outcomeStep(label, { status: 0, signal: null, stdout: '', stderr: '', state: measured.includes(label) ? 'measured' : 'passed', peakMb: 1000, startedAt: entry.start, endedAt: entry.end });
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
  const readers: StepId[] = ['test', 'types', 'lint', 'wiring', 'analyses', 'hfs', 'ratchet'];
  for (const reader of readers) assert.ok(before(reader).has('prepare'), `${reader} reads the generated code and the built packages`);
  for (const writer of ['build', 'checks'] as const) for (const reader of readers) assert.ok(before(writer).has(reader), `${writer} rewrites what ${reader} reads`);
  assert.ok(before('checks').has('build'), 'both keep their verdicts in one folder and build in place');
  assert.deepEqual([...before('coverage')].sort(), ['prepare', 'test'], 'coverage reads the lcov of the unit run');
  assert.deepEqual([...before('sonar')].sort(), ['prepare', 'test'], 'so do the baselines');
  assert.ok(before('hfs').has('lint') && before('hfs').has('analyses'), 'the rules leave out what lint reports and read the analyses');
  assert.ok(!before('analyses').has('lint'), 'the analyses do not wait for lint');
  for (const id of ['test', 'types', 'lint', 'wiring', 'analyses'] as const) assert.deepEqual([...before(id)], ['prepare'], `${id} runs beside the others`);
  for (const id of ['format', 'db', 'audit', 'uiaudit', 'prepare'] as const) assert.equal(before(id).size, 0, `${id} waits for nothing`);
  assert.deepEqual([...before('sonar-scan')].sort(), CHECK_GRAPH.map((spec) => spec.id).filter((id) => id !== 'sonar-scan').sort(), 'the scan is last');
  for (const spec of CHECK_GRAPH) {
    assert.ok(!before(spec.id).has(spec.id), `${spec.id} does not wait for itself`);
    // `after` names a step even when another one stands between them: a run may select one without the other.
    if (spec.id !== 'coverage' && spec.id !== 'sonar' && spec.id !== 'sonar-scan') assert.deepEqual([...before(spec.id)].filter((id) => !spec.after.includes(id)), [], `${spec.id} names every step it waits for`);
  }
});

void test('steps that wait for nothing run together, and the runs come back in graph order whatever order they ended in', async () => {
  const clock = fakeClock();
  const pool = fakePool(clock, 10, { test: 60_000, types: 5_000, lint: 20_000, analyses: 30_000, build: 4_000 });
  const bodies = bodiesOf({ build: child('build'), hfs: nothing, analyses: child('analyses'), lint: child('lint'), types: child('types'), test: child('test'), prepare: child('prepare') });
  const runs = await clock.drive(runPlan(pool.orchestrate, { bodies, clock }));
  assert.deepEqual(runs.map((run) => run.id), ['prepare', 'test', 'types', 'lint', 'analyses', 'hfs', 'build']);
  const at = Object.fromEntries(pool.ran.map((entry) => [entry.label, [entry.start, entry.end]]));
  assert.deepEqual(at, { prepare: [0, 1000], test: [1000, 61_000], types: [1000, 6_000], lint: [1000, 21_000], analyses: [1000, 31_000], build: [61_000, 65_000] });
  assert.equal(byId(runs, 'hfs').startedAt, 31_000, 'the rules start when the last of what they read has ended');
});

void test('the children of the more important step are admitted first when the host holds one at a time', async () => {
  const clock = fakeClock();
  const pool = fakePool(clock, 1, {});
  await clock.drive(runPlan(pool.orchestrate, { bodies: bodiesOf({ format: nothing, types: child('types'), wiring: child('wiring'), analyses: child('analyses'), lint: child('lint'), test: child('test') }), clock }));
  assert.deepEqual(pool.ran.map((entry) => entry.label), ['test', 'lint', 'analyses', 'types', 'wiring']);
});

void test('a step that is not selected is no step of the plan, and none waits for it', () => {
  const { steps } = checkPlan({ bodies: bodiesOf({ hfs: nothing, checks: nothing }) });
  assert.deepEqual(steps.map((step) => [step.id, step.after]), [['hfs', []], ['checks', ['hfs']]]);
});

void test("a side's ESLint children are asked for at once, and the wait of those the host does not hold yet is no work of the step", async () => {
  const files = Array.from({ length: 6000 }, (_unused, index) => `src/${String(index).padStart(5, '0')}.ts`);
  const parts = eslintParts(files, 600);
  assert.equal(parts.length, 10);
  assert.ok(parts.every((part) => part.length <= 600), 'no child takes more than its share');
  assert.deepEqual(parts.flat(), files, 'every file is judged once, in order');
  assert.equal(eslintParts(files.slice(0, 500), 600).length, 1, 'a side within one share is one child');
  assert.ok(eslintParts(files.slice(0, 40), 1).every((part) => part.length === 1), 'a share of one file is one file a child');
  assert.deepEqual(eslintParts([], 600), [], 'no files, no child');
  const clock = fakeClock();
  const pool = fakePool(clock, 3, { other: 2_500 });
  const bodies = bodiesOf({
    test: async (context) => { await Promise.all([0, 1, 2].map(() => ask(context, 'other', 'test'))); return GREEN; },
    lint: async (context) => {
      await clock.sleep(500);
      const answers = allChildren(parts.map((_part, index) => () => ask(context, `chunk ${String(index)}`, 'eslint')));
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
  const row = stepRow(lint, { reused: 1, checked: 2 });
  assert.deepEqual([row.seconds, row.waited, row.children, row.peakMb, row.reused, row.checked], [4.5, 2, 3, 3000, 1, 2], 'half a second of its own and four of its children');
  assert.equal(peakOf(lint.meter), 3000, 'the RAM of those that ran together, not of the ten that were asked for');
});

void test('a step with a child that was only measured reaches no verdict, whatever its body answered; the children and the steps after it still run', async () => {
  const clock = fakeClock();
  const pool = fakePool(clock, 10, {}, ['chunk 1', 'build']);
  const seen: string[] = [];
  let unjudged: readonly StepId[] = [];
  const bodies = bodiesOf({
    // A body that swallows the refusal, as a scope's tool error does, cannot make the step green.
    lint: async (context) => {
      for (const label of ['chunk 0', 'chunk 1', 'chunk 2']) try { await ask(context, label, 'eslint'); seen.push(label); } catch (error) { assert.ok(isMeasured(error)); }
      return GREEN;
    },
    types: child('types'),
    build: async ({ run }) => { await run({ kind: 'build', label: 'build', cwd: '.', argv: ['npm', 'run', 'build'], env: {} }); return GREEN; },
    'sonar-scan': async (context) => { unjudged = context.unjudged; return GREEN; },
  });
  const { steps, ended } = checkPlan({ bodies, clock });
  const results = await clock.drive(pool.orchestrate(steps));
  assert.deepEqual(seen, ['chunk 0', 'chunk 2']);
  for (const id of ['lint', 'build'] as const) assert.ok(isMeasured(ended.get(id)?.error), `${id} says it was only measured`);
  assert.equal(ended.get('types')?.status, 'done');
  assert.deepEqual([...unjudged].sort(), ['build', 'lint'], 'a step after them knows which reached no verdict');
  assert.deepEqual(results.filter((result) => result.state === 'failed').map((result) => result.id), ['lint', 'build']);
  await assert.rejects(clock.drive(runPlan(pool.orchestrate, { bodies, clock })), isMeasured);
});

void test('children that end in any order are answered in list order, and a failure is thrown only when every child has ended', async () => {
  const clock = fakeClock();
  const ended: number[] = [];
  const child = (at: number, fail?: Error) => async (): Promise<number> => { await clock.sleep((5 - at) * 100); ended.push(at); if (fail !== undefined) throw fail; return at; };
  assert.deepEqual(await clock.drive(allChildren([0, 1, 2, 3].map((at) => child(at)))), [0, 1, 2, 3]);
  assert.deepEqual(ended, [3, 2, 1, 0]);
  ended.length = 0;
  const measured = Object.assign(new Error('measured'), { code: 'HEAVY_MEASURED' });
  const broken = new Error('broken');
  const deferred = Object.assign(new Error('deferred'), { code: 'HEAVY_DEFERRED' });
  const endingOf = (children: (() => Promise<number>)[]): Promise<unknown> => clock.drive(allChildren(children).then(() => undefined, (error: unknown) => error));
  assert.equal(await endingOf([child(0, measured), child(1), child(2, broken)]), broken, 'a failure outranks a child that was only measured');
  assert.deepEqual(ended, [2, 1, 0], 'none is left running');
  assert.equal(await endingOf([child(0, broken), child(1, deferred)]), deferred, 'a refusal of the queue outranks both');
});

void test('a part of a step that throws is kept by its name and the parts beside it keep their findings; a refusal of the queue still ends the step', async () => {
  const parts = partsInTurn();
  const thrown = new Error('Unexpected end of JSON input');
  const good = async (): Promise<{ findings: string[]; lines: string[] }> => ({ findings: ['a'], lines: ['said'] });
  assert.deepEqual(await parts.of('project checks', good), { findings: ['a'], lines: ['said'] });
  assert.deepEqual(await parts.of('distribution', async () => { throw thrown; }), { findings: [], lines: [] });
  assert.deepEqual(await parts.of('boot entries', good), { findings: ['a'], lines: ['said'] });
  assert.deepEqual(parts.broken, [{ name: 'distribution', error: thrown }]);
  assert.doesNotThrow(() => { parts.end(); });
  const deferred = Object.assign(new Error('deferred'), { code: 'HEAVY_DEFERRED' });
  await assert.rejects(parts.of('nivoos packages', async () => { throw deferred; }), (error) => error === deferred);
  assert.equal(await parts.of('nivoos packages', async () => { throw Object.assign(new Error('measured'), { code: 'HEAVY_MEASURED' }); }), undefined);
  assert.throws(() => { parts.end(); }, /measured/u);
});

void test("a child's share is the files its heap holds, never more than the plan's chunk", () => {
  const plan = (lintChunk: number): string => JSON.stringify({ parentMb: 4096, lintChunk });
  assert.equal(eslintChildFiles({ [ESLINT_HEAP_ENV]: '8192', [MEMORY_PLAN_ENV]: plan(600) }), 600, 'the plan chunk at the eslint cap');
  assert.equal(eslintChildFiles({ [ESLINT_HEAP_ENV]: '4096', [MEMORY_PLAN_ENV]: plan(600) }), 300, 'half the heap, half the files');
  assert.equal(eslintChildFiles({ [ESLINT_HEAP_ENV]: '8192', [MEMORY_PLAN_ENV]: plan(5000) }), 600, 'a plan chunk the heap cannot hold is cut to the heap');
  assert.equal(eslintChildFiles({ [ESLINT_HEAP_ENV]: '8192', [MEMORY_PLAN_ENV]: plan(200) }), 200, 'a smaller plan chunk stands');
  assert.equal(eslintChildFiles({ [ESLINT_HEAP_ENV]: '8192' }), 600, 'without a plan the heap bounds the child');
  assert.equal(eslintChildFiles({ [MEMORY_PLAN_ENV]: plan(600) }), 600, 'without a heap the plan bounds the child');
  assert.equal(eslintChildFiles({}), Number.POSITIVE_INFINITY, 'without both a side is one child');
});

void test('a red step says so with its findings and stops no other; a green one says so whatever its children did', async () => {
  const clock = fakeClock();
  const pool = fakePool(clock, 10, {});
  const bodies = bodiesOf({ lint: async () => ({ findings: [{ rule: 'no-var' }] }), hfs: nothing, build: child('build') });
  const { steps, ended } = checkPlan({ bodies, clock });
  const results = await clock.drive(pool.orchestrate(steps));
  assert.deepEqual(results.map((result) => [result.id, result.state, result.output]), [
    ['lint', 'failed', { ok: false, findings: [{ rule: 'no-var' }] }], ['hfs', 'passed', { ok: true, findings: [] }], ['build', 'passed', { ok: true, findings: [] }],
  ]);
  assert.deepEqual([...ended.values()].map((run) => run.status), ['done', 'done', 'done'], 'a red verdict is a verdict');
});

void test('a step that threw stands among the runs with its error; only the host ends the run, once every step has ended, with the same error whatever order they ended in', async () => {
  const lintError = new Error('eslint did not complete');
  const typesError = new Error('tsc did not complete');
  const deferred = Object.assign(new Error('deferred'), { code: 'HEAVY_DEFERRED' });
  const measured = Object.assign(new Error('measured'), { code: 'HEAVY_MEASURED' });
  const endingOf = async (lint: [number, Error], types: [number, Error]): Promise<StepRun[] | Error> => {
    const clock = fakeClock();
    const pool = fakePool(clock, 10, { build: 9_000 });
    const failing = ([ms, error]: [number, Error]): StepBody => async () => { await clock.sleep(ms); throw error; };
    const ending = await clock.drive(runPlan(pool.orchestrate, { bodies: bodiesOf({ lint: failing(lint), types: failing(types), build: child('build') }), clock }).catch((error: Error) => error));
    assert.equal(pool.ran.length, 1, 'build, after the failed steps, still ran');
    return ending;
  };
  for (const [lintAt, typesAt] of [[10, 20], [20, 10]] as const) {
    const runs = await endingOf([lintAt, lintError], [typesAt, typesError]);
    assert.ok(Array.isArray(runs));
    assert.deepEqual(brokenSteps(runs).map(({ id, error }) => [id, error]).sort(([a], [b]) => String(a).localeCompare(String(b))), [['lint', lintError], ['types', typesError]]);
    assert.equal(runs.find((run) => run.id === 'build')?.status, 'done');
  }
  assert.equal(await endingOf([10, lintError], [20, deferred]), deferred, 'a refusal of the queue outranks both');
  assert.equal(await endingOf([10, measured], [20, typesError]), typesError, 'a child that was only measured comes last');
});

void test('a step that reads the answer of another ends with the error of that one when it reached none', async () => {
  const clock = fakeClock();
  const broken = new Error('the analysis did not complete');
  const bodies = bodiesOf({ analyses: async () => { throw broken; }, hfs: async (context) => { context.require('analyses'); return GREEN; }, lint: nothing });
  const { steps, ended } = checkPlan({ bodies, clock });
  await clock.drive(fakePool(clock, 1, {}).orchestrate(steps));
  assert.equal(ended.get('hfs')?.error, broken);
  assert.deepEqual(brokenSteps([...ended.values()]), [{ id: 'analyses', error: broken, readers: ['hfs'] }], 'told once, with the step that read it');
  assert.equal(ended.get('lint')?.status, 'done');
});

void test('a step the orchestrator never started leaves the run without a verdict', async () => {
  const run = runPlan(async (steps) => steps.map((step) => ({ id: step.id, state: 'stopped', output: undefined, reason: 'interrupted' })), { bodies: bodiesOf({ lint: nothing }) });
  await assert.rejects(run, /the lint step did not run: interrupted/u);
});

void test('lint scale follows the plan and fractional weights preserve order and isolate oversized files', () => {
  const plan = { parentMb: 4096, lintChunk: 6, lintReferenceHeapMb: 4096, lintSourceKiBPerFile: 8 };
  const budget = eslintChildFiles({ [ESLINT_HEAP_ENV]: '2048', [MEMORY_PLAN_ENV]: JSON.stringify(plan) });
  assert.equal(budget, 3);
  const parts = eslintParts(['1.5', '1.5', '0.5', '2.1', '10', '1'], budget, Number);
  assert.deepEqual(parts, [['1.5', '1.5'], ['0.5'], ['2.1'], ['10'], ['1']]);
});
