import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
// The specs load the BUILT dist, the way jest loads the runner.
const report: typeof import('../src/world-report.ts') = require('../dist/world-report.js');

test('only a file that passed whole and at once is green: a retry, a sandbox skip and a run cut short are not', () => {
  const passed = { status: 'passed', invocations: 1 };
  const result = (over: object) => ({ numFailingTests: 0, numPassingTests: 1, numPendingTests: 0, testResults: [passed], ...over });
  const of = (value: unknown, sandboxed = false, cut = false): string => report.verdictOf(value as never, { sandboxed, cut });
  assert.equal(of(result({})), 'green');
  assert.equal(of(result({ numFailingTests: 1 })), 'red');
  assert.equal(of(undefined), 'red');
  assert.equal(of(result({ testExecError: { message: 'x' } })), 'red');
  assert.equal(of(result({ testResults: [passed, { status: 'passed', invocations: 2 }] })), 'red', 'red and then green in the same run');
  assert.equal(of(result({ numPassingTests: 0, numPendingTests: 3 }), true), 'skipped');
  assert.equal(of(result({ numPendingTests: 1 }), true), 'skipped', 'part of a live file skipped proves no whole file');
  assert.equal(of(result({ numPendingTests: 1 })), 'green', 'a test the author skipped is in the spec itself');
  assert.equal(of(result({}), false, true), 'cut');
});

test('a spec declares itself exclusive with `exclusive: true` in its useTestWorld call, and nowhere else', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'world-report-'));
  const put = (name: string, text: string): string => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return file;
  };
  try {
    const of = (text: string): boolean => report.isExclusive(put('be/src/tests/e2e/flow/x.e2e-spec.ts', text));
    assert.equal(of("const world = useTestWorld({ apps: ['api'], exclusive: true })\n"), true);
    assert.equal(of("const world = useTestWorld<Names>({\n  apps: { api: { options: (w) => ({ url: w.db.primary.url }) } },\n  testTimeoutMs: 30_000,\n  exclusive: true,\n})\n"), true);
    assert.equal(of("const world = useTestWorld({ apps: ['api'] })\n"), false);
    assert.equal(of("const world = useTestWorld({ apps: ['api'], exclusive: false })\n"), false);
    assert.equal(of("const options = { exclusive: true }\n"), false, 'a literal outside a useTestWorld call is no marker');
    assert.equal(report.isExclusive(path.join(root, 'missing.e2e-spec.ts')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the report distinguishes runs, failures and sandbox skips', () => {
  const line = { spec: 'be/a.ts', kind: 'contract', ms: 1200, why: 'selected', outcome: 'ran' } as const;
  const failed = { ...line, ms: 400, outcome: 'failed' } as const;
  const skipped = { ...line, why: 'no sandbox', outcome: 'skipped' } as const;
  assert.equal(report.reportLine(line), '  ran     be/a.ts  (1.2s, selected)');
  assert.equal(report.reportLine(failed), '  FAILED  be/a.ts  (400ms, selected)');
  assert.equal(report.reportLine(skipped), '  skipped be/a.ts  (no sandbox)');
  assert.equal(report.summary([line, failed, skipped]), 'starci test: 3 spec file(s), 1 ran, 1 failed, 1 skipped; 1.6s spent');
  assert.equal(report.duration(123000), '2m03s');
});
