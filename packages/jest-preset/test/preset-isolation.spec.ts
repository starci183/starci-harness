import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { removeTree } from './preset-fixture.ts';
import { worldState, isolationRepo, runE2e, resultsOf, timelineOf, concurrencyOf, slotsOf } from './preset-world-fixture.ts';

test('e2e isolation: in one preset run, three e2e files that each register a GraphQL type named Person all pass, even with --runInBand', async () => {
  const root = isolationRepo({ stockRunner: false });
  try {
    for (const extra of [[], ['--runInBand'], ['--maxWorkers=2']]) {
      const { status, report, output } = await runE2e(root, extra);
      const results = resultsOf(report);
      assert.deepEqual(Object.keys(results).sort((left, right) => left.localeCompare(right)), ['first.e2e-spec.ts', 'second.e2e-spec.ts', 'third.e2e-spec.ts'], `${extra.join(' ')}\n${output}`);
      for (const [file, result] of Object.entries(results)) assert.equal(result.status, 'passed', `${extra.join(' ') || 'default'}: ${file}: ${result.message}`);
      assert.equal(status, 0, output);
    }
  } finally {
    removeTree(root);
  }
});

test('e2e isolation is the runner: on the stock in-band runner the same files collide on the process-global registry', async () => {
  const root = isolationRepo({ stockRunner: true });
  try {
    const { status, report } = await runE2e(root, ['--runInBand']);
    const results = resultsOf(report);
    // jest orders the files itself: whichever runs first passes, the one after it inherits the registry and fails to boot.
    const outcomes = Object.values(results).map((result) => result.status).sort((left, right) => left.localeCompare(right));
    assert.deepEqual(outcomes, ['failed', 'failed', 'passed']);
    assert.match(Object.values(results).find((result) => result.status === 'failed')?.message ?? '', /Cannot determine a GraphQL output type/);
    assert.equal(status, 1);
  } finally {
    removeTree(root);
  }
});

test('the world runner is sequential by default, one file at a time on one slot, whatever jest --maxWorkers says and however many slots the world provisioned', async () => {
  const root = isolationRepo({ stockRunner: false, state: worldState(3) });
  try {
    for (const extra of [[], ['--maxWorkers=3'], ['--maxWorkers=2'], ['--runInBand']]) {
      fs.rmSync(path.join(root, 'timeline.log'), { force: true });
      const { status, output } = await runE2e(root, extra, {});
      assert.equal(status, 0, output);
      const events = timelineOf(root);
      assert.equal(events.length, 6, output);
      assert.equal(concurrencyOf(events), 1, `${extra.join(' ')}: ${events.map((e) => `${e.event} ${e.label}@${e.slot}`).join(', ')}`);
      assert.deepEqual(slotsOf(events), ['1'], 'one slot is used');
      assert.equal(new Set(events.map((entry) => entry.pid)).size, 3, 'each file ran in a process of its own');
    }
  } finally {
    removeTree(root);
  }
});

test('the world runner runs up to min(STARCI_TEST_WORLD_WORKERS, slots) files at once, each in its own process, never two on one slot', async () => {
  const root = isolationRepo({ stockRunner: false, state: worldState(2) });
  try {
    const widths: Array<[string, number]> = [['3', 2], ['2', 2], ['1', 1], ['0', 1], ['many', 1]];
    for (const [workers, width] of widths) {
      fs.rmSync(path.join(root, 'timeline.log'), { force: true });
      const { status, output } = await runE2e(root, [], { STARCI_TEST_WORLD_WORKERS: workers });
      assert.equal(status, 0, output);
      const events = timelineOf(root);
      assert.equal(events.length, 6, output);
      assert.equal(concurrencyOf(events), width, `${workers}: ${events.map((e) => `${e.event} ${e.label}@${e.slot}`).join(', ')}`);
      for (const entry of events) assert.ok(['1', '2'].slice(0, width).includes(entry.slot), `${entry.label} ran on slot ${entry.slot}`);
      assert.equal(new Set(events.map((entry) => entry.pid)).size, 3, 'each file ran in a process of its own');
    }
  } finally {
    removeTree(root);
  }
});
