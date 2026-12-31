import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { removeTree, require } from './preset-fixture.ts';
import { E2E_SPEC, worldState, isolationRepo, spawnE2e, runE2e, timelineOf, concurrencyOf, slotsOf, type WorldState } from './preset-world-fixture.ts';

test('the world runner widens with the slots the world provisioned: three workers on three slots run three files at once', async () => {
  const root = isolationRepo({ stockRunner: false, state: worldState(3) });
  try {
    const { status, output } = await runE2e(root, [], { STARCI_TEST_WORLD_WORKERS: '3' });
    assert.equal(status, 0, output);
    const events = timelineOf(root);
    assert.equal(concurrencyOf(events), 3, events.map((e) => `${e.event} ${e.label}@${e.slot}`).join(', '));
    assert.deepEqual(slotsOf(events), ['1', '2', '3']);
  } finally {
    removeTree(root);
  }
});

test('the workers the world published for a kind are the files that kind runs at once, capped by the slots', async () => {
  for (const [workers, slots, width] of [[{ e2e: 2 }, 3, 2], [{ e2e: 3 }, 3, 3], [{ e2e: 3 }, 2, 2], [{ integration: 3 }, 3, 1], [{ e2e: 1 }, 3, 1]] as const) {
    const root = isolationRepo({ stockRunner: false, state: worldState(slots, { ...workers }) });
    try {
      const { status, output } = await runE2e(root, [], {});
      assert.equal(status, 0, output);
      const events = timelineOf(root);
      assert.equal(concurrencyOf(events), width, `${JSON.stringify(workers)} on ${String(slots)} slots: ${events.map((e) => `${e.event} ${e.label}@${e.slot}`).join(', ')}`);
    } finally {
      removeTree(root);
    }
  }
});

test('an exclusive spec runs alone, after the parallel files of its kind', async () => {
  const root = isolationRepo({ stockRunner: false, state: worldState(3, { e2e: 3 }) });
  try {
    const exclusive = path.join(root, 'src', 'tests', 'e2e', 'people', 'first.e2e-spec.ts');
    fs.writeFileSync(exclusive, `// useTestWorld({ apps: ['api'], exclusive: true })\n${E2E_SPEC('the first file')}`);
    const { status, output } = await runE2e(root, [], {});
    assert.equal(status, 0, output);
    const events = timelineOf(root);
    const labels = events.map((entry) => `${entry.event} ${entry.label}`);
    const firstStart = labels.indexOf('start the first file');
    assert.deepEqual(labels.slice(0, firstStart).filter((label) => label.startsWith('end')).length, 2, `both parallel files ended before it started: ${labels.join(', ')}`);
    assert.deepEqual(labels.slice(firstStart), ['start the first file', 'end the first file'], 'it ran alone, last');
    assert.match(output, /first\.e2e-spec\.ts.*exclusive, alone/);
    assert.equal(concurrencyOf(events), 2, 'the other two ran in parallel');
  } finally {
    removeTree(root);
  }
});

test('the selected flow starts and ends its world on every run and reports repeat failures', async () => {
  const root = isolationRepo({ stockRunner: false, state: worldState(2) });
  try {
    const folder = path.join(root, '.starcistacks', 'cache', 'test', 'e2e');
    fs.mkdirSync(folder, { recursive: true });
    const sentinel = path.join(folder, 'people.jsonl');
    fs.writeFileSync(sentinel, 'untouched\n');
    const run = () => runE2e(root, ['--testPathPattern=third[.]e2e-spec'], {});
    for (const expected of [0, 0, 1, 1]) {
      if (expected === 1) fs.writeFileSync(path.join(root, 'src', 'tests', 'e2e', 'people', 'third.e2e-spec.ts'), 'test("breaks", () => { expect(1).toBe(2) })\n');
      const { status, output } = await run();
      assert.equal(status, expected, output);
      assert.match(output, expected === 0 ? /ran +\S*third\.e2e-spec/ : /FAILED +\S*third\.e2e-spec/);
      assert.doesNotMatch(output, /(?:first|second)\.e2e-spec/);
      const log = path.join(root, 'world.log');
      assert.equal(fs.readFileSync(log, 'utf8').trim(), 'up down');
      fs.rmSync(log);
      assert.equal(fs.readFileSync(sentinel, 'utf8'), 'untouched\n');
    }
  } finally {
    removeTree(root);
  }
});

test('the runner writes each report as json for the verb that started the run', async () => {
  const root = isolationRepo({ stockRunner: false, state: worldState(1) });
  try {
    fs.mkdirSync(path.join(root, '.starcistacks'), { recursive: true });
    const reportFile = path.join(root, '.world', 'world-report.json');
    await runE2e(root, [], { STARCI_TEST_REPORT: reportFile });
    const report: { lines: Array<{ spec: string; outcome: string; ms: number }>; summary: string } = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
    assert.deepEqual(report.lines.map((line) => line.outcome), ['ran', 'ran', 'ran']);
    assert.match(report.summary, /3 ran, 0 failed/);
    await runE2e(root, [], { STARCI_TEST_REPORT: reportFile });
    const repeated: { lines: Array<{ outcome: string }> } = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
    assert.deepEqual(repeated.lines.map((line) => line.outcome), ['ran', 'ran', 'ran']);
  } finally {
    removeTree(root);
  }
});

test('a state file of another test-world protocol is a typed pair mismatch naming both versions, never a fallback mode', async () => {
  const states: WorldState[] = [{ version: 1, runId: 'r' }, { version: 3, library: '@starci/test-world@9.0.0', runId: 'r', slots: [{ slot: 1 }] }];
  for (const state of states) {
    const root = isolationRepo({ stockRunner: false, state });
    try {
      const { status, output } = await spawnE2e(root, []);
      assert.notEqual(status, 0, output);
      assert.match(output, /JEST_PRESET_WORLD_PAIR_MISMATCH/);
      const pkg: { version: string } = require('../package.json');
      const version = pkg.version.replaceAll('.', String.raw`\.`);
      assert.match(output, new RegExp(`@starci/jest-preset@${version}`));
      assert.match(output, state.library === undefined ? /@starci\/test-world before 1\.1\.0/ : /@starci\/test-world@9\.0\.0/);
      assert.match(output, /canon-pins/);
      assert.equal(fs.existsSync(path.join(root, 'timeline.log')), false, 'no file ran');
    } finally {
      removeTree(root);
    }
  }
});
