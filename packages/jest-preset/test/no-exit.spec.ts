// A call that ends the process during a jest run (src/no-exit.ts): the spec that met it is red and named, the others are still judged, and a spec's own mock stays.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { node } from './spawn.ts';

const require = createRequire(import.meta.url);
const PRESET = require.resolve('../dist/index.js');
const JEST = require.resolve('jest/package.json');
const FLOOR = { lines: 0, branches: 0, functions: 0, statements: 0 };
const OPTIONS = { coverage: { roots: ['src/modules/domain/*/'], roles: ['service'], excludes: [], perFile: FLOOR } };

interface Report {
  readonly testResults: readonly { readonly name: string; readonly status: string; readonly message: string }[];
}

/** Runs the preset's jest over `files` (paths below the back end), each project as the preset makes it; `without` takes the setup file away, as it was before. */
const jest = async (files: Readonly<Record<string, string>>, { without = false, args = [] }: { readonly without?: boolean; readonly args?: readonly string[] } = {}): Promise<{ status: number | null; said: string; specs: Record<string, string>; messages: string }> => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'preset-exit-'));
  const be = path.join(root, 'be');
  const put = (file: string, source: string): void => {
    fs.mkdirSync(path.dirname(path.join(be, file)), { recursive: true });
    fs.writeFileSync(path.join(be, file), source);
  };
  try {
    put('apps/.keep', '');
    put('src/tests/tsconfig.json', JSON.stringify({ compilerOptions: { module: 'commonjs', target: 'es2022', isolatedModules: true } }));
    for (const [file, source] of Object.entries(files)) put(file, source);
    put('jest.config.js', `const config = require(${JSON.stringify(PRESET)}).starciJestConfig(${JSON.stringify(OPTIONS)})
for (const project of config.projects) {
  delete project.preset
  ${without ? 'delete project.setupFiles' : ''}
  for (const entry of Object.values(project.transform)) entry[0] = require.resolve(entry[0])
}
module.exports = config
`);
    const report = path.join(be, 'report.json');
    const run = await node([path.join(path.dirname(JEST), 'bin', 'jest.js'), '--ci', '--json', '--outputFile', report, ...args], {
      cwd: be, env: { ...process.env, NODE_PATH: path.dirname(path.dirname(JEST)) }, timeout: 120_000,
    });
    const results = fs.existsSync(report) ? (JSON.parse(fs.readFileSync(report, 'utf8')) as Report).testResults : [];
    return {
      status: run.status,
      said: run.stdout + run.stderr,
      specs: Object.fromEntries(results.map((one) => [path.basename(one.name), one.status])),
      messages: results.map((one) => one.message).join('\n'),
    };
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
};

const RED = 'test("is red", () => { expect(1).toBe(2) })\n';
const GREEN = 'test("is green", () => { expect(1).toBe(1) })\n';

// Every run has a scratch repository of its own: two cases run at a time.
describe('a call that ends the process', { concurrency: 2 }, () => {
test('a process.exit(0) in one spec used to end the run green without a report, with a red spec beside it; now both are red and the call is named', { timeout: 240_000 }, async () => {
  const files = { 'src/a-exits.spec.ts': 'test("stops", () => { process.exit(0) })\n', 'src/b-red.spec.ts': RED };
  for (const args of [['--runInBand'], ['--runInBand', '--forceExit']]) {
    const before = await jest(files, { without: true, args });
    assert.deepEqual([before.status, before.specs], [0, {}], before.said);
    const now = await jest(files, { args });
    assert.equal(now.status, 1, now.said);
    assert.deepEqual(now.specs, { 'a-exits.spec.ts': 'failed', 'b-red.spec.ts': 'failed' });
    assert.match(now.messages, /JEST_PRESET_PROCESS_ENDED: process\.exit\(0\) was called in .*a-exits\.spec\.ts \("stops"\)/u);
  }
});

test('every way out is refused, in a promise nobody waits for as well, in every project', { timeout: 120_000 }, async () => {
  const now = await jest({
    'src/late.spec.ts': 'test("late", async () => { void Promise.reject(new Error("x")).catch(() => process.exit(0)); await new Promise((done) => setTimeout(done, 100)) })\n',
    'src/really.spec.ts': 'test("really", () => { (process as unknown as { reallyExit: (code: number) => void }).reallyExit(0) })\n',
    'src/abort.spec.ts': 'import process from "node:process"\ntest("abort", () => { process.abort() })\n',
    'src/green.spec.ts': GREEN,
    'src/tests/contract/one/exits.contract-spec.ts': 'test("contract", () => { process.exit(0) })\n',
    'src/tests/integration/one/exits.integration-spec.ts': 'test("integration", () => { process.exit(0) })\n',
  });
  assert.equal(now.status, 1, now.said);
  assert.deepEqual(now.specs, { 'late.spec.ts': 'failed', 'really.spec.ts': 'failed', 'abort.spec.ts': 'failed', 'green.spec.ts': 'passed', 'exits.contract-spec.ts': 'failed', 'exits.integration-spec.ts': 'failed' });
});

test('a clean run stays green: a spec with its own mock, one that sets exitCode back and one whose child process exits', { timeout: 120_000 }, async () => {
  const now = await jest({
    'src/green.spec.ts': GREEN,
    'src/mock.spec.ts': `test("own mock", () => {
  const exit = jest.spyOn(process, "exit").mockImplementation((() => undefined) as never)
  process.exit(3)
  expect(exit).toHaveBeenCalledWith(3)
  exit.mockRestore()
  expect(() => process.exit(3)).toThrow("JEST_PRESET_PROCESS_ENDED")
})
`,
    'src/code.spec.ts': 'test("exit code", () => { const before = process.exitCode; process.exitCode = 2; expect(process.exitCode).toBe(2); process.exitCode = before })\n',
    'src/child.spec.ts': 'import { spawnSync } from "node:child_process"\ntest("child", () => { expect(spawnSync(process.execPath, ["-e", "process.exit(3)"]).status).toBe(3) })\n',
  });
  assert.equal(now.status, 0, now.said);
  assert.deepEqual(new Set(Object.values(now.specs)), new Set(['passed']));
  assert.equal(Object.keys(now.specs).length, 4);
});
});
