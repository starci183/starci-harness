// The lines a run writes on stderr (check/progress.mts): a step that counts says how far it is, and one that cannot count says that it runs and for how long.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createProgress } from './progress.mjs';

/** A sink on a clock of the spec's own, and the lines it wrote without their time of day. */
function sink() {
  let at = Date.UTC(2027, 0, 1);
  const lines: string[] = [];
  const progress = createProgress({ now: () => at, write: (text) => lines.push(text.trimEnd().replace(/^\[\S+ /u, '[')) });
  return { progress, lines, pass: (seconds: number): void => { at += seconds * 1000; } };
}

test('a step that has counted nothing says how long it has been running, never a count', () => {
  const { progress, lines, pass } = sink();
  const step = progress.step('hfs', 'structure', 40);
  for (let tick = 0; tick < 4; tick += 1) { pass(5); step.tick(); }
  step.end();
  assert.deepEqual(lines, ['[+0s 0%] hfs structure start, 40 files', '[+10s 0%] hfs structure running, 10s', '[+20s 0%] hfs structure running, 20s', '[+20s 100%] hfs structure done, 40 files in 20s']);
});

test('once it has counted, every line has the count: at each tenth of the files, and every ten seconds without a new one', () => {
  const { progress, lines, pass } = sink();
  const step = progress.step('test', 'unit specs', 40);
  pass(1);
  for (const done of [1, 2, 3, 4]) step.tick(done);
  pass(10);
  step.tick();
  assert.deepEqual(lines.slice(1), ['[+1s 10%] test unit specs 4/40 (10%)', '[+11s 10%] test unit specs 4/40 (10%)']);
});
