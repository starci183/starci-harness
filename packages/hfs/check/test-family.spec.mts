// What the `test` family makes of a run of Jest (check/test-family.mts), on a double that writes what Jest writes: its JSON report and its coverage report. The real Jest is in
// test-family.heavy.spec.mts.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFakeSession } from './fake-session.mjs';
import { runTestFamily, runUnitSpecs, type JudgeCoverage } from './test-family.mjs';
import { installJest, jestSaying } from '../test/fixtures/jest-double.mts';
import type { HeavyNodeRequest, HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';

const ONE = 'be/src/one.spec.ts', TWO = 'be/src/two.spec.ts';

function app(t: TestContext): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'test-family-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const file of ['package.json', 'be/package.json']) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), '{}'); }
  installJest(root);
  return root;
}

const family = async (root: string, execute: HeavyNodeRun, judge: JudgeCoverage = () => ({ ok: true, findings: [] })) => {
  const session = createFakeSession({ root });
  return { session, result: await runTestFamily({ session, execute, judge, expected: 2 }) };
};
const passed = { status: 'passed' }, failed = { status: 'failed', message: 'expected 1' };

test('a run hands Jest the whole unit project in the form of a shard, and judges the coverage it measured', async (t) => {
  const root = app(t), asked: HeavyNodeRequest[] = [], judged: string[] = [];
  const { session, result } = await family(root, jestSaying(root, { specs: { [ONE]: passed, [TWO]: passed } }, asked), (lcov) => { judged.push(fs.readFileSync(lcov, 'utf8')); return { ok: true, findings: [] }; });
  assert.deepEqual([result.ok, result.failed, result.died, result.lcov], [true, [], undefined, path.join(root, 'be/coverage/lcov.info')]);
  const [request] = asked as [HeavyNodeRequest];
  assert.deepEqual([asked.length, request.kind, request.cwd, request.env?.STARCI_COVERAGE_SHARD], [1, 'test', path.join(root, 'be'), '1']);
  for (const flag of ['--ci', '--coverage', '--passWithNoTests']) assert.ok(request.args.includes(flag), flag);
  assert.deepEqual(request.args.slice(request.args.indexOf('--selectProjects')).slice(0, 2), ['--selectProjects', 'unit'], 'the specs of the other projects are not its own');
  assert.deepEqual(judged, ['be:measured'], 'merged from the back end, whose folder the sources are named from');
  assert.deepEqual(session.reports, [{ family: 'test', reason: 'every spec, every run', checked: 2, findings: 0 }]);
  assert.equal(fs.existsSync(path.dirname(request.args[request.args.indexOf('--outputFile') + 1] as string)), false, 'what the run wrote beside the coverage is gone');
  assert.equal(process.cwd() === path.join(root, 'be'), false);
});

test('the progress counts the spec files Jest says it finished, each once, and has no count while nothing was heard', async (t) => {
  const root = app(t), both = { [ONE]: passed, [TWO]: failed };
  const ticks = async (prints?: readonly string[]): Promise<unknown[]> => {
    const { session } = await family(root, jestSaying(root, { specs: both, prints }));
    return session.events.flatMap((event) => (event.kind === 'tick' ? [event.done] : []));
  };
  assert.deepEqual(await ticks(['\u001b[0m\u001b[7m\u001b[32m PASS \u001b[39m\u001b[27m unit src/one.spec.ts (5.1 s)\nFAIL un', 'it src/two.spec.ts\n  PASS is a word of a test\n', 'Summary of all failing tests\nFAIL unit src/two.spec.ts (12 ms)\n']), [1, 2]);
  assert.deepEqual(await ticks(), [], 'a CLI that hands no output on');
});

test('the findings of the coverage make the family red', async (t) => {
  const root = app(t);
  const { result } = await family(root, jestSaying(root, { specs: { [ONE]: passed } }), () => ({ ok: false, findings: ['below'] }));
  assert.deepEqual([result.ok, result.failed, result.report.findings], [false, [], 1]);
});

test('a failed spec is named, and the coverage of a run with one is merged and not judged', async (t) => {
  const root = app(t);
  const { result } = await family(root, jestSaying(root, { specs: { [TWO]: failed, [ONE]: passed } }), () => assert.fail('the coverage was judged'));
  assert.deepEqual([result.ok, result.failed, result.report.checked, result.report.findings], [false, [TWO], 2, 1]);
  assert.equal(fs.readFileSync(result.lcov as string, 'utf8'), 'be:measured');
});

test('a spec whose worker died under it has no verdict: the run died, and a spec that reported failing is still named', async (t) => {
  const root = app(t);
  const died = 'A jest worker process (pid=42) was terminated by another process: signal=SIGKILL, exitCode=null.';
  const { result } = await family(root, jestSaying(root, { specs: { [ONE]: { status: 'failed', message: `  ● Test suite failed to run\n\n    ${died}` }, [TWO]: failed } }), () => assert.fail('the coverage was judged'));
  assert.deepEqual([result.ok, result.failed, result.died, result.report.checked, result.report.findings], [false, [TWO], died, 1, 2]);
});

test('a runner that dies before its report is the same one failure, and the lcov of an earlier run is not read as its own', async (t) => {
  const root = app(t);
  fs.mkdirSync(path.join(root, 'be/coverage'));
  fs.writeFileSync(path.join(root, 'be/coverage/lcov.info'), 'old');
  const { result } = await family(root, jestSaying(root, { report: false, coverage: false, status: 134, stderr: 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\n 1: node::Abort' }));
  assert.deepEqual([result.ok, result.failed, result.died, result.lcov], [false, [], 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory', undefined]);
  assert.equal(fs.existsSync(path.join(root, 'be/coverage/lcov.info')), false);
});

test('a run without a verdict is a tool error, never green: no report, a red exit no spec explains, or no coverage', async (t) => {
  const root = app(t);
  await assert.rejects(family(root, jestSaying(root, { report: false, status: 1, stderr: 'Validation Error: no such option' })), /Jest gave no verdict \(exit 1\): Validation Error/u);
  await assert.rejects(family(root, jestSaying(root, { specs: { [ONE]: passed }, status: 1, stderr: 'the global teardown threw' })), /Jest exited with 1 though no spec failed: the global teardown threw/u);
  await assert.rejects(family(root, jestSaying(root, { specs: { [ONE]: passed }, coverage: false })), /ran 1 spec\(s\) and wrote no coverage report/u);
  await assert.rejects(family(root, jestSaying(root, { specs: { [ONE]: passed }, status: null })), { code: 'HFS_NODE_INCOMPLETE' });
});

test('an app without a unit spec is green and measures nothing', async (t) => {
  const root = app(t);
  const { result } = await family(root, jestSaying(root, { coverage: false }), () => assert.fail('the coverage was judged'));
  assert.deepEqual([result.ok, result.lcov, result.report.checked], [true, undefined, 0]);
});

test('the specs that pass only in an environment of their own are counted in the line of the family', async (t) => {
  const root = app(t);
  const { result } = await family(root, jestSaying(root, { specs: { [ONE]: passed }, stderr: 'JEST_PRESET_SHARED_STATE: one.spec.ts\n' }));
  assert.match(result.report.reason, /^every spec, every run \(1 passed only in an environment of its own/u);
});

test('named specs are handed over by path in as many command lines as they need, measured only when asked', async (t) => {
  const root = app(t), asked: HeavyNodeRequest[] = [];
  const many = Array.from({ length: 400 }, (_unused, at) => `be/src/${'deep/'.repeat(20)}${String(at)}.spec.ts`);
  const run = await runUnitSpecs({ appRoot: root, execute: jestSaying(root, { specs: { [ONE]: passed } }, asked), scratch: path.join(root, 'scratch'), only: many, coverage: false, workers: 1 });
  const given = asked.map(({ args }) => args.slice(args.indexOf('--runTestsByPath') + 1));
  assert.ok(given.length > 1);
  assert.deepEqual(given.flat(), many.map((spec) => spec.slice('be/'.length)));
  for (const { args, workers } of asked) assert.deepEqual([args.includes('--coverage'), args.includes('--coverage=false'), args.includes('--passWithNoTests'), args.join(' ').length < 30_000, workers], [false, true, false, true, 1]);
  assert.deepEqual([run.coverage, [...run.specs]], [[], [[ONE, true]]]);
});
