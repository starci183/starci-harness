// proves: HFS_FORMAT
// The format check judges every file it is given, each run: a short list here, a long one in one child of the pool that splits it over threads.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { batches, formatFindings, formatThreads, FORMAT_BATCH, FORMAT_MAX_THREADS } from './format.mjs';
import type { HeavyNodeRequest } from '../runtime/scripts/api/node/run-node.mjs';
import { nativeTestNode } from '../test/fixtures/heavy-node.mts';

function tree(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cache-format-'));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

test('a list is cut in order, and takes as many threads as its size, the cores and the free memory allow', () => {
  assert.deepEqual(batches([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.equal(batches(Array.from({ length: 200 }, (_, i) => i)).length, Math.ceil(200 / FORMAT_BATCH));
  assert.equal(formatThreads(3000, 28, 16_000), FORMAT_MAX_THREADS);
  assert.equal(formatThreads(300, 28, 16_000), 2);
  assert.equal(formatThreads(3000, 2, 16_000), 1);
  assert.equal(formatThreads(3000, 28, 600), 2);
  assert.equal(formatThreads(3000, 1, 0), 1);
});

test('a long list is judged in children of the pool with the repository\'s own prettier, a short one here, and both agree', async (t) => {
  const prettierRoot = path.dirname(createRequire(import.meta.url).resolve('prettier/package.json'));
  const files: Record<string, string> = { '.prettierrc': JSON.stringify({ semi: true, singleQuote: true }), 'package.json': '{}' };
  for (let i = 0; i < 300; i += 1) files[`src/f${String(i).padStart(3, '0')}.ts`] = i % 50 === 0 ? 'export const a={b:1}\n' : "export const a = { b: 1 };\n";
  const root = tree(files);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'node_modules'));
  fs.symlinkSync(prettierRoot, path.join(root, 'node_modules', 'prettier'), 'junction');
  const list = Object.keys(files).filter((f) => f.endsWith('.ts'));
  const progress: number[] = [];
  const asked: HeavyNodeRequest[] = [];
  const execute = async (request: HeavyNodeRequest) => { asked.push(request); return nativeTestNode(request); };
  const parallel = await formatFindings({ repoRoot: root, files: list, execute, onProgress: (n) => progress.push(n) });
  assert.deepEqual(parallel.map((f) => f.path), ['src/f000.ts', 'src/f050.ts', 'src/f100.ts', 'src/f150.ts', 'src/f200.ts', 'src/f250.ts']);
  assert.equal(progress.at(-1), 300);
  assert.deepEqual(asked.map(({ kind, label, cwd }) => [kind, label, cwd]), [['eslint', 'app check format', root]]);
  const short = await formatFindings({ repoRoot: root, files: list.slice(0, 101), execute });
  assert.deepEqual(short, parallel.slice(0, 3));
  assert.equal(asked.length, 1, 'a short list starts no child');
  fs.rmSync(path.join(root, 'node_modules', 'prettier'), { recursive: true });
  await assert.rejects(formatFindings({ repoRoot: root, files: list, execute }), { code: 'HFS_FORMAT_TOOL_MISSING' });
  await assert.rejects(formatFindings({ repoRoot: root, files: list, execute: async () => ({ status: 134, signal: null, stdout: '', stderr: 'gone' }) }), { code: 'HFS_NODE_INCOMPLETE' });
});

test('a child whose threads fill their heap ends in the message that names the cap\'s setting', async (t) => {
  const prettierRoot = path.dirname(createRequire(import.meta.url).resolve('prettier/package.json'));
  const files: Record<string, string> = { 'package.json': '{}' };
  const large = `export const rows = [${'{ a: 1, b: [2, 3] },'.repeat(20_000)}];\n`;
  for (let i = 0; i < 300; i += 1) files[`src/f${String(i)}.ts`] = large;
  const root = tree(files);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'node_modules'));
  fs.symlinkSync(prettierRoot, path.join(root, 'node_modules', 'prettier'), 'junction');
  const execute = async (request: HeavyNodeRequest) => nativeTestNode({ ...request, env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=48' } });
  await assert.rejects(formatFindings({ repoRoot: root, files: Object.keys(files).filter((f) => f.endsWith('.ts')), execute }), { code: 'HFS_NODE_INCOMPLETE', message: /ran out of its JavaScript heap, so nothing was judged\. The cap is caps\.eslint\.capMb/u });
});
