// The orchestration of `app check` (cache/schedule.mts) on a fake pool and a fake clock: the steps run one after another in priority order and never overlap, a side's ESLint
// children are handed over at once and the pool runs as many as it holds (what each takes is a fixed measure), a child that waits counts nowhere, a step with a child that was
// only measured reaches no verdict, and a red step cancels no other.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CHECK_GRAPH, createLanes, peakOf, runGraph, stepRow, type Clock, type StepBody, type StepId, type StepRun } from '../cache/schedule.mjs';
import { ESLINT_HEAP_ENV, eslintChildFiles, eslintParts } from '../lint/run.mjs';
import { MEMORY_PLAN_ENV } from '../runtime/scripts/api/node/memory-plan.mjs';
import { allChildren, isMeasured, type HeavyNodeRequest, type HeavyNodeResult, type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import type { ParityRun } from '../cache/parity-family.mjs';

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

/** The need of each kind on the fake host, MB: the heap caps of a pool, and a test run's parent and one worker. */
const NEED = { tsc: 8000, eslint: 8000, test: 9000, build: 4000 } as const;
const WORKER_MB = 1500;

interface Ran { readonly label: string; readonly start: number; end: number; readonly workers: number | undefined }

/**
 * The CLI's pool over `roomMb` of RAM on `cores` cores: first come, first served; the head starts when the room less what runs covers its need, or when nothing runs; a test
 * run takes the workers the rest of its room holds, at most the cores less one and what its caller capped. Each child runs `durations[label]` of fake time.
 */
function fakePool(clock: FakeClock, roomMb: number, durations: Readonly<Record<string, number>>, cores = 28, measured: readonly string[] = []): { run: HeavyNodeRun; parity: ParityRun; ran: Ran[] } {
  const ran: Ran[] = [];
  const queue: { need: number; go: () => void }[] = [];
  let used = 0;
  let running = 0;
  const serve = (): void => {
    while (queue.length > 0) {
      const head = queue[0] as (typeof queue)[number];
      if (running > 0 && used + head.need > roomMb) return;
      queue.shift();
      head.go();
    }
  };
  const admitted = (need: number): Promise<void> => new Promise((resolve) => { queue.push({ need, go: () => { used += need; running += 1; resolve(); } }); serve(); });
  const release = (need: number): void => { used -= need; running -= 1; serve(); };
  const one = async (kind: keyof typeof NEED, label: string, workers: number | undefined): Promise<HeavyNodeResult> => {
    const base = NEED[kind];
    await admitted(base);
    const free = roomMb - used;
    const sized = kind === 'test' ? Math.max(1, Math.min(workers ?? cores - 1, Math.floor(free / WORKER_MB) + 1)) : undefined;
    const extra = sized === undefined ? 0 : (sized - 1) * WORKER_MB;
    used += extra;
    const entry: Ran = { label, start: clock.now(), end: -1, workers: sized };
    ran.push(entry);
    await clock.sleep(durations[label] ?? 1000);
    entry.end = clock.now();
    used -= extra;
    release(base);
    return { status: 0, signal: null, stdout: '', stderr: '', state: measured.includes(label) ? 'measured' : 'passed', peakMb: base + extra, startedAt: entry.start, endedAt: entry.end, workers: sized };
  };
  return {
    ran,
    run: (request: HeavyNodeRequest) => one(request.kind, request.label, request.workers),
    parity: async (request) => one('build', request.label, undefined),
  };
}

/** A step that runs one child of `kind` labelled with the step's id. */
const child = (kind: HeavyNodeRequest['kind'], label: string): StepBody => async ({ execute }) => {
  await (execute as HeavyNodeRun)({ kind, label, args: [], cwd: '.', maxBuffer: 1 });
};

const byId = (runs: readonly StepRun[], id: StepId): StepRun => runs.find((run) => run.id === id) as StepRun;

void test('the steps run one after another in priority order, none overlaps another, and each starts only after the steps it needs', async () => {
  const clock = fakeClock();
  const pool = fakePool(clock, 40_000, { test: 60_000, types: 5_000, lint: 20_000, wiring: 3_000, build: 4_000, 'sonar-scan': 2_000 });
  const bodies = new Map<StepId, StepBody>([
    ['test', child('test', 'test')], ['types', child('tsc', 'types')], ['lint', child('eslint', 'lint')], ['wiring', child('test', 'wiring')],
    ['build', async ({ parity }) => { await parity({ kind: 'build', label: 'build', cwd: '.', argv: [], env: {} }); }],
    ['sonar-scan', async ({ parity }) => { await parity({ kind: 'build', label: 'sonar-scan', cwd: '.', argv: [], env: {} }); }],
    ['coverage', async () => undefined], ['hfs', async () => undefined],
  ]);
  const runs = await clock.drive(runGraph({ bodies, execute: pool.run, parity: pool.parity, lanes: createLanes(27), clock }));
  const sequence = [...runs].sort((a, b) => a.order - b.order);
  assert.equal(sequence.map((run) => run.id).join(' '), 'test lint hfs types wiring build coverage sonar-scan', 'the priority order of the graph, each step after the steps it needs');
  for (let at = 1; at < sequence.length; at += 1) {
    const step = sequence[at] as StepRun;
    const before = sequence[at - 1] as StepRun;
    assert.ok(step.startedAt >= before.endedAt, `${step.id} starts after ${before.id} ended`);
  }
  assert.equal(runs.map((run) => run.id).join(' '), CHECK_GRAPH.filter((spec) => bodies.has(spec.id)).map((spec) => spec.id).join(' '), 'the runs come back in graph order');
  assert.equal(Math.max(...runs.map((run) => run.endedAt)), 60_000 + 5_000 + 20_000 + 3_000 + 4_000 + 2_000, 'the run lasts the sum of its steps');
  for (const [at, entry] of pool.ran.entries()) for (const other of pool.ran.slice(at + 1)) assert.ok(other.start >= entry.end, `${other.label} was admitted after ${entry.label} ended: no two heavy steps overlap`);
});

void test('a step never starts before the one before it ended, even when the room would hold both', async () => {
  const clock = fakeClock();
  const pool = fakePool(clock, 200_000, { test: 10_000, lint: 4_000 });
  const bodies = new Map<StepId, StepBody>([['test', child('test', 'test')], ['lint', child('eslint', 'lint')]]);
  await clock.drive(runGraph({ bodies, execute: pool.run, parity: pool.parity, lanes: createLanes(27), clock }));
  assert.deepEqual(pool.ran.map((entry) => [entry.label, entry.start, entry.end]), [['test', 0, 10_000], ['lint', 10_000, 14_000]]);
});

void test("a side's ESLint children are handed over at once: the pool runs as many as it holds, and one that waits counts nowhere", async () => {
  const files = Array.from({ length: 6000 }, (_unused, index) => `src/${String(index).padStart(5, '0')}.ts`);
  const parts = eslintParts(files, 600);
  assert.equal(parts.length, 10);
  assert.ok(parts.every((part) => part.length <= 600), 'no child takes more than its share');
  assert.deepEqual(parts.flat(), files, 'every file is judged once, in order');
  assert.equal(eslintParts(files.slice(0, 500), 600).length, 1, 'a side within one share is one child');
  assert.ok(eslintParts(files.slice(0, 40), 1).every((part) => part.length === 1), 'a share of one file is one file a child');
  assert.deepEqual(eslintParts([], 600), [], 'no files, no child');
  const clock = fakeClock();
  const pool = fakePool(clock, 3 * NEED.eslint + 500, {});
  let asked = 0;
  const execute: HeavyNodeRun = (request) => { asked += 1; return pool.run(request); };
  const lanes = createLanes(27);
  const bodies = new Map<StepId, StepBody>([['lint', async ({ execute: run }) => {
    const answers = allChildren(parts.map((_part, index) => () => (run as HeavyNodeRun)({ kind: 'eslint', label: `chunk ${String(index)}`, args: [], cwd: '.', maxBuffer: 1 })));
    await new Promise((resolve) => { setImmediate(resolve); });
    assert.equal(asked, 10, 'every child is with the pool before any ended');
    await answers;
  }]]);
  const runs = await clock.drive(runGraph({ bodies, execute, parity: pool.parity, lanes, clock }));
  assert.deepEqual(pool.ran.map((entry) => entry.start), [0, 0, 0, 1000, 1000, 1000, 2000, 2000, 2000, 3000], 'three at a time, first come first served');
  assert.equal(stepRow(byId(runs, 'lint'), undefined).children, 3, 'the children that ran together, not the ten that were asked for');
  assert.equal(peakOf(byId(runs, 'lint').meter), 3 * NEED.eslint, 'and the RAM they held together');
  assert.equal(lanes.free(), 27);
});

void test('a step with a child that was only measured reaches no verdict, whatever its body answered; the children and the steps after it still run', async () => {
  const clock = fakeClock();
  const pool = fakePool(clock, 40_000, {}, 28, ['chunk 1', 'build']);
  const seen: string[] = [];
  let unjudged: readonly StepId[] = [];
  const bodies = new Map<StepId, StepBody>([
    // A body that swallows the refusal, as a scope's tool error does, cannot make the step green.
    ['lint', async ({ execute }) => {
      for (const label of ['chunk 0', 'chunk 1', 'chunk 2']) {
        try { await (execute as HeavyNodeRun)({ kind: 'eslint', label, args: [], cwd: '.', maxBuffer: 1 }); seen.push(label); } catch (error) { assert.ok(isMeasured(error)); }
      }
    }],
    ['types', child('tsc', 'types')],
    ['build', async ({ parity }) => { await parity({ kind: 'build', label: 'build', cwd: '.', argv: [], env: {} }); }],
    ['sonar-scan', async (context) => { unjudged = context.unjudged; }],
  ]);
  const runs = await clock.drive(runGraph({ bodies, execute: pool.run, parity: pool.parity, lanes: createLanes(27), clock }));
  assert.deepEqual(seen, ['chunk 0', 'chunk 2']);
  for (const id of ['lint', 'build'] as const) {
    assert.equal(byId(runs, id).status, 'failed');
    assert.ok(isMeasured(byId(runs, id).error), `${id} says it was only measured`);
  }
  assert.equal(byId(runs, 'types').status, 'done');
  assert.deepEqual([...unjudged].sort(), ['build', 'lint'], 'a step after them knows which reached no verdict');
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
  const held = Object.assign(new Error('held'), { code: 'HOST_HELD', exitCode: 75 });
  const endingOf = (children: (() => Promise<number>)[]): Promise<unknown> => clock.drive(allChildren(children).then(() => undefined, (error: unknown) => error));
  assert.equal(await endingOf([child(0, measured), child(1), child(2, broken)]), broken, 'a failure outranks a child that was only measured');
  assert.deepEqual(ended, [2, 1, 0], 'none is left running');
  assert.equal(await endingOf([child(0, broken), child(1, held)]), held, 'a hold of the host outranks both');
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

void test('a red or failing step cancels no other: every step ends, and its dependents still run', async () => {
  const clock = fakeClock();
  const pool = fakePool(clock, 40_000, { test: 5_000 });
  let built = false;
  const bodies = new Map<StepId, StepBody>([
    ['types', async () => { throw new Error('tsc did not complete'); }],
    ['test', child('test', 'test')],
    ['lint', async () => undefined],
    ['build', async () => { built = true; }],
  ]);
  const runs = await clock.drive(runGraph({ bodies, execute: pool.run, parity: pool.parity, lanes: createLanes(7), clock }));
  assert.equal(byId(runs, 'types').status, 'failed');
  assert.match(String((byId(runs, 'types').error as Error).message), /tsc did not complete/u);
  assert.equal(byId(runs, 'test').status, 'done', 'the unit run ran to its end');
  assert.equal(built, true, 'build, after the failed step, still ran');
});

void test('the unit run is sized by the pool at its own start and holds no lane: 38 GB and 12 cores give it more than one worker after other steps ran', async () => {
  const room = 38_000;
  const lanes = createLanes(11);
  const seen: number[] = [];
  const clock = fakeClock();
  const pool = fakePool(clock, room, { lint: 2_000, types: 2_000, test: 10_000 }, 12);
  const bodies = new Map<StepId, StepBody>([
    ['lint', child('eslint', 'lint')],
    ['types', child('tsc', 'types')],
    ['test', child('test', 'test')],
  ]);
  // A graph where the unit run comes after lint and tsc: it is sized on its own start, whatever ran before it.
  const graph = CHECK_GRAPH.map((spec) => (spec.id === 'test' ? { ...spec, priority: 1 } : spec));
  const execute: HeavyNodeRun = (request) => { if (request.kind === 'test') seen.push(lanes.free()); return pool.run(request); };
  const runs = await clock.drive(runGraph({ bodies, graph, execute, parity: pool.parity, lanes, clock }));
  assert.deepEqual([...runs].sort((a, b) => a.order - b.order).map((run) => run.id), ['lint', 'types', 'test'], 'the unit run came after the other steps');
  const jest = pool.ran.find((entry) => entry.label === 'test') as Ran;
  assert.equal(jest.workers, Math.min(11, Math.floor((room - NEED.test) / WORKER_MB) + 1), 'the workers are what the room holds, up to the cores less one');
  assert.ok((jest.workers ?? 0) > 1, 'more than one worker');
  assert.deepEqual(seen, [11], 'the unit run holds no lane: every lane is free when it is handed over');
  assert.equal(stepRow(byId(runs, 'test'), { reused: 1, checked: 2 }).workers, jest.workers);
  assert.equal(lanes.free(), 11, 'every lane is back once the steps ended');
});

void test('a child that names its workers keeps that cap (the jest discovery), and the lanes cap the single-process children', async () => {
  const clock = fakeClock();
  const pool = fakePool(clock, 40_000, {});
  const bodies = new Map<StepId, StepBody>([['test', async ({ execute }) => { await (execute as HeavyNodeRun)({ kind: 'test', label: 'discovery', args: [], cwd: '.', maxBuffer: 1, workers: 1 }); }]]);
  await clock.drive(runGraph({ bodies, execute: pool.run, parity: pool.parity, lanes: createLanes(9), clock }));
  assert.equal(pool.ran[0]?.workers, 1);
  const one = createLanes(2);
  assert.equal(await one.take(5), 2, 'a child takes at most the free lanes');
  const waiting = one.take(1);
  one.give(1);
  assert.equal(await waiting, 1, 'and waits for one when none is free');
});

void test('the unit run is the first step and is sized on the whole room, the lint and tsc children follow on what it left', async () => {
  const clock = fakeClock();
  const room = 40_000;
  const pool = fakePool(clock, room, { test: 30_000, types: 5_000, 'lint be': 5_000, 'lint fe': 5_000 });
  const lanes = createLanes(27);
  // The low-priority steps are listed first: the graph's priorities, not the order of the bodies, decide the sequence.
  const bodies = new Map<StepId, StepBody>([
    ['types', child('tsc', 'types')],
    ['lint', async ({ execute }) => { await Promise.all([child('eslint', 'lint be'), child('eslint', 'lint fe')].map((body) => body({ execute, parity: pool.parity, unjudged: [] }))); }],
    ['test', child('test', 'test')],
  ]);
  const runs = await clock.drive(runGraph({ bodies, execute: pool.run, parity: pool.parity, lanes, clock }));
  assert.equal(pool.ran[0]?.label, 'test', 'the unit run is admitted first');
  const jest = pool.ran[0] as Ran;
  assert.equal(jest.workers, Math.floor((room - NEED.test) / WORKER_MB) + 1, 'sized on the whole room, none of it taken by a lint child');
  assert.equal(stepRow(byId(runs, 'test'), undefined).workers, jest.workers);
  const lint = pool.ran.filter((entry) => entry.label.startsWith('lint'));
  assert.equal(lint.length, 2);
  for (const entry of lint) assert.ok(entry.start >= jest.end, `${entry.label} was admitted after the unit run, on what it left`);
  assert.ok(CHECK_GRAPH.find((spec) => spec.id === 'test')?.priority as number > (CHECK_GRAPH.find((spec) => spec.id === 'lint')?.priority as number), 'the graph ranks the unit run above lint');
  assert.ok((CHECK_GRAPH.find((spec) => spec.id === 'lint')?.priority as number) > (CHECK_GRAPH.find((spec) => spec.id === 'types')?.priority as number), 'and lint above tsc');
  assert.equal(lanes.free(), 27, 'every lane is back once the steps ended');
});

void test('a step whose work is wholly reused asks no slot and costs no time, so the unit run keeps the whole room', async () => {
  const clock = fakeClock();
  const room = 40_000;
  const pool = fakePool(clock, room, { test: 10_000 });
  const bodies = new Map<StepId, StepBody>([['lint', async () => undefined], ['types', async () => undefined], ['test', child('test', 'test')]]);
  const runs = await clock.drive(runGraph({ bodies, execute: pool.run, parity: pool.parity, lanes: createLanes(27), clock }));
  assert.deepEqual(pool.ran.map((entry) => entry.label), ['test'], 'only the unit run was admitted');
  assert.equal(pool.ran[0]?.workers, Math.floor((room - NEED.test) / WORKER_MB) + 1);
  for (const id of ['lint', 'types'] as const) assert.equal(byId(runs, id).endedAt - byId(runs, id).startedAt, 0, `${id}, wholly reused, took no time`);
});

void test('lint scale follows the plan and fractional weights preserve order and isolate oversized files', () => {
  const plan = { parentMb: 4096, lintChunk: 6, lintReferenceHeapMb: 4096, lintSourceKiBPerFile: 8 };
  const budget = eslintChildFiles({ [ESLINT_HEAP_ENV]: '2048', [MEMORY_PLAN_ENV]: JSON.stringify(plan) });
  assert.equal(budget, 3);
  const parts = eslintParts(['1.5', '1.5', '0.5', '2.1', '10', '1'], budget, Number);
  assert.deepEqual(parts, [['1.5', '1.5'], ['0.5'], ['2.1'], ['10'], ['1']]);
});
