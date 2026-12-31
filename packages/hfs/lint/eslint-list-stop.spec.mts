// The stop of the ESLint list runner (lint/eslint-list.cts): a child whose heap is over half its limit, or whose answer is full, ends between two batches and names what it left.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempRoot } from '../runtime/engine/temp-root.mjs';

const RUNNER = fileURLToPath(new URL('./eslint-list.cjs', import.meta.url));

/**
 * A stand-in `eslint` driven by `plan.json` beside it: from the `heavyAt`th call of lintFiles on it holds more than half of the heap, the `crashAt`th call
 * throws, a file named `red*` has a finding and one named `hushed*` a suppressed one. Every result carries what the real one carries, source text and all.
 */
const STAND_IN = `
const fs = require('node:fs'), path = require('node:path'), v8 = require('node:v8');
const plan = () => JSON.parse(fs.readFileSync(path.join(__dirname, 'plan.json'), 'utf8'));
const held = [];
let calls = 0;
const message = { ruleId: 'x/rule', message: 'said', line: 1, column: 2, endLine: 1, endColumn: 9, severity: 2, nodeType: 'Program', fix: { range: [0, 1], text: 'y' }, suggestions: [{ desc: 'z' }] };
exports.ESLint = class {
  static async outputFixes(results) { fs.writeFileSync(path.join(__dirname, 'fixed.json'), JSON.stringify(results.map((result) => result.output))); }
  async lintFiles(files) {
    calls += 1;
    const { heavyAt, crashAt } = plan();
    if (calls === crashAt) throw new Error('boom');
    if (calls === heavyAt) {
      const half = v8.getHeapStatistics().heap_size_limit * 0.55;
      while (v8.getHeapStatistics().used_heap_size < half) held.push(new Array(131072).fill(calls));
    }
    return files.map((file) => {
      const red = path.basename(file).startsWith('red'), hushed = path.basename(file).startsWith('hushed');
      return { filePath: path.resolve(file), errorCount: red ? 1 : 0, fatalErrorCount: 0, warningCount: 0, fixableErrorCount: 0, fixableWarningCount: 0, source: 'SOURCE TEXT', output: 'SOURCE TEXT fixed',
        usedDeprecatedRules: [], messages: red ? [message] : [], suppressedMessages: hushed ? [{ ...message, suppressions: [{ kind: 'directive' }] }] : [] };
    });
  }
};
`;

interface Plan { heavyAt?: number; crashAt?: number }
interface Group { rules: string[]; files: string[]; untyped: boolean }
interface Ask { files: string[]; batch: number; bytes?: number; fix?: boolean; only?: Group[]; journal?: boolean }
interface Printed { filePath: string; errorCount: number; messages: Record<string, unknown>[]; suppressedMessages: Record<string, unknown>[]; [key: string]: unknown }

const names = (count: number, prefix = 'f'): string[] => Array.from({ length: count }, (_, at) => `${prefix}${String(at)}.ts`);

/** Runs the runner over a fresh side folder with a small heap; `left` is null when it wrote no file, `journal` the keys its journal holds. */
function lint(t: TestContext, plan: Plan, { files, batch, bytes = 2 ** 30, fix = false, only, journal = false }: Ask) {
  const root = fs.mkdtempSync(path.join(tempRoot(), 'hfs-lint-stop-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pkg = path.join(root, 'node_modules', 'eslint');
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"side","private":true}');
  fs.writeFileSync(path.join(pkg, 'package.json'), '{"name":"eslint","version":"0.0.0"}');
  fs.writeFileSync(path.join(pkg, 'index.js'), STAND_IN);
  fs.writeFileSync(path.join(pkg, 'plan.json'), JSON.stringify(plan));
  const out = path.join(root, 'left.json'), stream = path.join(root, 'journal.jsonl'), job = path.join(root, 'job.json');
  fs.writeFileSync(job, JSON.stringify({ files, fix, stop: { batch, bytes, out }, ...(only === undefined ? {} : { only }), ...(journal ? { stream: { file: stream, batch } } : {}) }));
  const run = spawnSync(process.execPath, ['--max-old-space-size=200', '--max-semi-space-size=1', RUNNER, job], { cwd: root, encoding: 'utf8', windowsHide: true });
  const read = <T,>(file: string, parse: (text: string) => T): T | null => (fs.existsSync(file) ? parse(fs.readFileSync(file, 'utf8')) : null);
  const results = run.stdout === '' ? [] : JSON.parse(run.stdout) as Printed[];
  return {
    status: run.status, stderr: run.stderr, stdout: run.stdout, results,
    judged: results.map((result) => path.relative(fs.realpathSync(root), result.filePath)),
    left: read(out, (text) => (JSON.parse(text) as { left: string[] }).left),
    journal: read(stream, (text) => text.trim().split('\n').map((line) => (JSON.parse(line) as { key: string }).key)),
    fixed: read(path.join(pkg, 'fixed.json'), (text) => JSON.parse(text) as string[]),
  };
}

test('a full heap stops after the fourth batch: what was judged and what is left make the list', (t) => {
  const files = names(9);
  const run = lint(t, { heavyAt: 1 }, { files, batch: 2, journal: true });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(run.judged, files.slice(0, 8));
  assert.deepEqual(run.left, files.slice(8));
  assert.deepEqual(run.journal, files.slice(0, 8));
});

test('a heap that fills later stops at that batch', (t) => {
  const files = names(9);
  const run = lint(t, { heavyAt: 6 }, { files, batch: 1 });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual([run.judged, run.left], [files.slice(0, 6), files.slice(6)]);
});

test('no stop with room in the heap, before four batches, or after the last one', (t) => {
  for (const [plan, count] of [[{}, 9], [{ heavyAt: 1 }, 3], [{ heavyAt: 1 }, 4]] as const) {
    const files = names(count);
    const run = lint(t, plan, { files, batch: 1 });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual([run.judged, run.left], [files, null]);
  }
});

test('left covers the groups not yet judged and then the other files, and the batches count across them', (t) => {
  const [a, b, rest] = [names(3, 'a'), names(3, 'b'), names(2)];
  const only = [{ rules: ['x/rule'], files: a, untyped: false }, { rules: ['x/rule'], files: b, untyped: true }];
  const run = lint(t, { heavyAt: 1 }, { files: [...rest, ...a, ...b], batch: 1, only });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(run.judged, [...a, b[0]]);
  assert.deepEqual(run.left, [...b.slice(1), ...rest]);
});

test('small groups count by their files, so a full heap never leaves after a handful', (t) => {
  const files = names(10);
  const only = files.slice(0, 5).map((file) => ({ rules: ['x/rule'], files: [file], untyped: false }));
  const run = lint(t, { heavyAt: 1 }, { files, batch: 2, only });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual([run.judged, run.left], [files.slice(0, 9), files.slice(9)]);
});

test('an answer that is full stops after its first batch, whatever the heap holds', (t) => {
  const files = ['red.ts', ...names(5)];
  const run = lint(t, {}, { files, batch: 2, bytes: 1 });
  assert.equal(run.status, 1, run.stderr);
  assert.deepEqual([run.judged, run.left], [files.slice(0, 2), files.slice(2)]);
});

test('a finding in a batch before the stop keeps the run red', (t) => {
  const files = ['red.ts', ...names(5)];
  const run = lint(t, { heavyAt: 1 }, { files, batch: 1 });
  assert.equal(run.status, 1, run.stderr);
  assert.deepEqual(run.left, files.slice(4));
});

test('a crash leaves no left file', (t) => {
  for (const plan of [{ crashAt: 3 }, { heavyAt: 1, crashAt: 4 }]) {
    const run = lint(t, plan, { files: names(9), batch: 1 });
    assert.equal(run.status, 2);
    assert.match(run.stderr, /boom/u);
    assert.deepEqual([run.stdout, run.left], ['', null]);
  }
});

test('the printed results keep the suppressed findings and hold no source text', (t) => {
  const run = lint(t, {}, { files: ['red.ts', 'hushed.ts'], batch: 1 });
  assert.equal(run.status, 1, run.stderr);
  assert.doesNotMatch(run.stdout, /SOURCE TEXT|usedDeprecatedRules|"output"|"source"|"fix"|suggestions/u);
  const kept = { ruleId: 'x/rule', message: 'said', line: 1, column: 2, endLine: 1, severity: 2 };
  assert.deepEqual(run.results[0]?.messages, [kept]);
  assert.equal(run.results[0]?.errorCount, 1);
  assert.deepEqual(run.results[1]?.suppressedMessages, [{ ...kept, suppressions: [{ kind: 'directive' }] }]);
});

test('a fixing run keeps what the fixes are written from, also when it stops', (t) => {
  const files = names(6);
  const run = lint(t, { heavyAt: 1 }, { files, batch: 1, fix: true });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(run.left, files.slice(4));
  assert.equal(run.fixed?.length, 4);
  assert.equal(run.results[0]?.['output'], 'SOURCE TEXT fixed');
});
