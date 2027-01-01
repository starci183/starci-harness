import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { completedNode, runHeavyNode } from '../runtime/scripts/api/node/run-node.mjs';
import { contractEmitFindings, contractEmitFindingsAsync } from '../runtime/scripts/hfs/rules/be/contract.mjs';
import { emitContractsAsync } from '../emit/contracts.mjs';
import { main } from '../src/main.mjs';

test('a missing runner refuses at a live execution request, while nonheavy help remains usable', async () => {
  const request = { kind: 'tsc' as const, label: 'tsc', args: ['tsc'], cwd: process.cwd(), maxBuffer: 1024 };
  await assert.rejects(runHeavyNode(undefined, request), /HFS_NODE_RUNNER_MISSING/u);
  assert.equal(await main(['--help'], { stdout: () => undefined, stderr: () => undefined }), 0);
  assert.throws(() => completedNode({ status: null, signal: null, stdout: 'partial diagnostic', stderr: '', error: Object.assign(new Error('deadline'), { code: 'ETIMEDOUT' }) }, 'tsc'), /did not complete/u);
});

test('a child is judged by the state of its run: stopped and lost are incomplete', async () => {
  const request = { kind: 'tsc' as const, label: 'tsc be', args: ['tsc'], cwd: process.cwd(), maxBuffer: 1024 };
  const ran = (state: 'passed' | 'failed' | 'stopped' | 'lost', status: number | null) => runHeavyNode(async () => ({ status, signal: null, stdout: '', stderr: '', state }), request);
  assert.equal((await ran('passed', 0)).status, 0);
  assert.equal((await ran('failed', 2)).status, 2, 'a red exit is a judgement');
  for (const state of ['stopped', 'lost'] as const) await assert.rejects(ran(state, null), { code: 'HFS_NODE_INCOMPLETE' });
});

/** Gives each app an operation table, whose content no spec here reads. */
const withTables = (root: string, ...apps: readonly string[]): void => {
  for (const app of apps) {
    fs.mkdirSync(path.join(root, 'apps', app, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'apps', app, 'src/operations.ts'), 'export {};\n');
  }
};

test('an app without an operation table starts no worker for it, and a worker that prints nothing says the app serves no such contract', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'contract-none-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const asked: string[] = [];
  const emitted = await emitContractsAsync({ repoRoot: root, declaration: { apps: [{ name: 'api', kind: 'api' }] }, execute: async request => {
    asked.push(path.basename(request.args[0] ?? ''));
    return { status: 0, signal: null, stderr: '', stdout: '' };
  } });
  assert.deepEqual(asked, ['schema-worker.mjs']);
  assert.deepEqual([emitted.written, emitted.skipped], [[], ['api']]);
});

test('a contract worker that did not complete ends the emit and writes no snapshot', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'contract-stopped-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  withTables(root, 'one');
  await assert.rejects(emitContractsAsync({ repoRoot: root, declaration: { apps: [{ name: 'one', kind: 'api' }] }, execute: async () =>
    ({ status: 0, signal: null, stderr: '', stdout: 'type Query { ping: String }', state: 'stopped' }) }), { code: 'HFS_NODE_INCOMPLETE' });
  assert.equal(fs.existsSync(path.join(root, 'contracts')), false);
});

test('contract compilation runs one native worker for each contract and the async snapshot proof preserves the synchronous judgement', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'contract-workers-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  withTables(root, 'api');
  const requests: string[] = [];
  const emitted = await emitContractsAsync({ repoRoot: root, declaration: { apps: [{ name: 'api', kind: 'api' }] }, execute: async request => {
    assert.equal(request.kind, 'tsc');
    assert.equal(request.cwd, root);
    requests.push(path.basename(request.args[0] ?? ''));
    return { status: 0, signal: null, stderr: '', stdout: request.args[0]?.endsWith('schema-worker.mjs') ? 'type Query { ping: String }' : '{"openapi":"3.1.0"}' };
  } });
  assert.deepEqual(requests, ['schema-worker.mjs', 'operations-worker.mjs']);
  assert.deepEqual(emitted.written, ['contracts/api/schema.graphql', 'contracts/api/openapi.json']);
  const input = { repoRoot: root, files: emitted.written, repo: { profile: 'be', apps: [{ name: 'api', kind: 'api' }] }, emit: ({ outDir }: { outDir: string }) => {
    for (const file of emitted.written) {
      fs.mkdirSync(path.dirname(path.join(outDir, file)), { recursive: true });
      fs.copyFileSync(path.join(root, file), path.join(outDir, file));
    }
    return emitted;
  } };
  const sync = contractEmitFindings(input);
  assert.deepEqual(await contractEmitFindingsAsync(input), sync);
  assert.deepEqual(sync.findings, []);
});

