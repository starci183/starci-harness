// The whole-program analyses of the structure step (cache/side-analysis.mts): each runs in a node child of its own that the runner is handed as a `tsc`, and what the
// child answers is what the analysis answers in process. contexts/project/check-cache.md "What runs in a child".
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { analyseSides, type SideAnalysis } from '../cache/side-analysis.mjs';
import type { HeavyNodeRequest, HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { checkArchitecture } from '../runtime/scripts/hfs/architecture/index.mjs';
import { unusedSymbolFindings } from '../runtime/scripts/hfs/rules/unused-symbol.mjs';
import { analysisNode, appRepo, FILES, runPass } from './check-cache-structure-support.mjs';

const SOURCES: Record<string, string> = {
  ...FILES,
  'be/src/modules/domain/orders/orders.type.ts': 'export enum State { Active = "active", Retired = "retired" }\n',
  'be/src/modules/domain/orders/orders.service.ts': "import { State } from './orders.type';\nexport const run = () => State.Active;\n",
};
const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const filesOf = (side: string): string[] => Object.keys(SOURCES).filter((file) => file.startsWith(`${side}/`)).map((file) => file.slice(side.length + 1));
const both = (root: string): SideAnalysis[] => ['be', 'fe'].flatMap((side): SideAnalysis[] => [
  { step: 'machine', side, sideRoot: path.join(root, side) },
  { step: 'unused-symbol', side, sideRoot: path.join(root, side), files: filesOf(side), profile: side },
]);

test('a child answers what the analysis answers in process, on both sides', async (t) => {
  const root = appRepo(t, SOURCES);
  const answers = await analyseSides(analysisNode(), root, both(root));
  for (const side of ['be', 'fe']) {
    const repoRoot = path.join(root, side);
    assert.deepEqual(answers.of('machine', side), json(checkArchitecture({ repositoryRoot: repoRoot, surface: 'check' })), `machine ${side}`);
    assert.deepEqual(answers.of('unused-symbol', side), json(unusedSymbolFindings({ repoRoot, files: filesOf(side), repo: { profile: side }, ts: undefined })), `unused-symbol ${side}`);
  }
  assert.deepEqual((answers.of('unused-symbol', 'be') as { name: string }[]).map((found) => found.name), ['State.Retired'], 'the rule judged real sources');
});

test('every analysis is with the runner before the first one ends, as a tsc, and a request holds a path and no source', async (t) => {
  const root = appRepo(t, SOURCES);
  const asked: HeavyNodeRequest[] = [];
  let release: () => void = () => {};
  const open = new Promise<void>((resolve) => { release = resolve; });
  const child = analysisNode();
  const gated: HeavyNodeRun = async (request) => { asked.push(request); if (asked.length === 4) release(); await open; return child(request); };
  await analyseSides(gated, root, both(root));
  assert.deepEqual(asked.map((request) => [request.kind, request.label]), ['be', 'fe'].flatMap((side) => ['machine', 'unused-symbol'].map((step) => ['tsc', `app check hfs ${step} ${side}`])));
  assert.ok(asked.every((request) => request.args.length === 2 && request.args.every((arg) => path.isAbsolute(arg))), 'the worker and the path of its job');
  assert.ok(asked.every((request) => !JSON.stringify(request).includes('Retired')));
});

test('an error the analysis throws is thrown where its answer is read; a child that did not complete is an incomplete node', async (t) => {
  const root = appRepo(t, SOURCES);
  const broken: SideAnalysis = { step: 'unused-symbol', side: 'be', sideRoot: path.join(root, 'be'), files: null as never };
  const answers = await analyseSides(analysisNode(), root, [broken]);
  assert.throws(() => answers.of('unused-symbol', 'be'), /iterable/u);
  const aborted: HeavyNodeRun = async () => ({ status: 134, signal: null, stdout: '', stderr: 'JavaScript heap out of memory\n' });
  await assert.rejects(analyseSides(aborted, root, both(root)), (error: Error & { code?: string }) => error.code === 'HFS_NODE_INCOMPLETE' && error.message.includes('heap out of memory'));
});

test('a pass starts only the analyses no record holds, and none for the secrets family alone', async (t) => {
  const root = appRepo(t, SOURCES);
  const labels: string[] = [];
  const child = analysisNode();
  const execute: HeavyNodeRun = async (request) => { labels.push(request.label); return child(request); };
  await runPass(root, { execute, hfs: false, secrets: true });
  assert.deepEqual(labels.filter((label) => label.startsWith('app check hfs ')), []);
  await runPass(root, { execute });
  assert.deepEqual(labels.filter((label) => label.startsWith('app check hfs unused-symbol')).sort(), ['app check hfs unused-symbol be', 'app check hfs unused-symbol fe']);
  labels.length = 0;
  await runPass(root, { execute });
  assert.deepEqual(labels.filter((label) => label.startsWith('app check hfs unused-symbol')), [], 'the records serve them');
});

test('an analysis that was only measured ends the pass without a verdict and leaves no record', async (t) => {
  const root = appRepo(t, SOURCES);
  const child = analysisNode();
  const measured: HeavyNodeRun = async (request) => (request.label === 'app check hfs unused-symbol be'
    ? { status: null, signal: null, stdout: '', stderr: '', state: 'measured', startedAt: 0, endedAt: 1000 } : child(request));
  await assert.rejects(runPass(root, { execute: measured }), (error: Error & { code?: string }) => error.code === 'HEAVY_MEASURED');
  const { hfs } = await runPass(root);
  assert.ok(hfs.some((record) => record.step === 'unused-symbol' && record.path === 'be'), 'the next pass judged it');
});
