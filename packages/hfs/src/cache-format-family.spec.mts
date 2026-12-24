import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { runFormatFamily, FORMAT_FOLDER } from '../cache/format-family.mjs';
import { createFakeSession } from '../cache/fake-session.mjs';
import { hashText } from '../cache/hash.mjs';
import { batches, formatFindings, FORMAT_BATCH, FORMAT_CHILD_FILES, type Prettier } from '../managed/format.mjs';
import { familyLine } from '../cache/report.mjs';
import type { HeavyNodeRequest } from '../runtime/scripts/api/node/run-node.mjs';
import { nativeTestNode } from './fixtures/heavy-node.mts';

/** A prettier double: a text is formatted when it has no `;;`. It counts the files it was asked about. */
function fakePrettier(): Prettier & { checked: string[] } {
  const checked: string[] = [];
  return {
    checked,
    getFileInfo: () => ({ ignored: false, inferredParser: 'typescript' }),
    resolveConfig: () => ({}),
    check: (text, options) => {
      checked.push(path.basename(String(options['filepath'])));
      return !text.includes(';;');
    },
    format: (text) => text,
  };
}

function tree(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cache-format-'));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

test('a full run formats every file and records the verdicts, clean files included', async (t) => {
  const root = tree({ 'a.ts': 'ok\n', 'b.ts': 'bad;;\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const session = createFakeSession({ files: { 'a.ts': 'ok\n', 'b.ts': 'bad;;\n' }, mode: 'full', fullReason: '--fresh' });
  const prettier = fakePrettier();
  const { findings, report } = await runFormatFamily({ ...session, root }, { files: ['a.ts', 'b.ts'], prettier });
  assert.deepEqual(findings.map((f) => f.path), ['b.ts']);
  assert.equal(report.checked, 2);
  assert.equal(report.newFindings, 1);
  const records = session.replaced.get(FORMAT_FOLDER) ?? [];
  assert.deepEqual(records.map((r) => [r.path, r.findings.length]), [['a.ts', 0], ['b.ts', 1]]);
  assert.equal(familyLine(report), 'format: full (--fresh), checked 2, reused 0; findings 1 new, 0 known, 0 fixed');
});

test('a diff run reuses the verdict of an unchanged file and formats the changed and the added', async (t) => {
  const root = tree({ 'a.ts': 'ok\n', 'b.ts': 'fixed\n', 'c.ts': 'new\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const finding = { path: 'b.ts', line: 0, column: 0, rule: 'HFS_FORMAT', message: 'b.ts is not formatted by prettier; run `npm run format`' };
  const session = createFakeSession({
    files: { 'a.ts': 'ok\n', 'b.ts': 'fixed\n', 'c.ts': 'new\n' },
    records: { [FORMAT_FOLDER]: [
      { path: 'a.ts', step: 'prettier', hash: hashText('ok\n'), findings: [] },
      { path: 'b.ts', step: 'prettier', hash: hashText('bad;;\n'), findings: [finding] },
    ] },
  });
  const prettier = fakePrettier();
  const { findings, report } = await runFormatFamily({ ...session, root }, { files: ['a.ts', 'b.ts', 'c.ts'], prettier });
  assert.deepEqual(prettier.checked.sort(), ['b.ts', 'c.ts']);
  assert.deepEqual(findings, []);
  assert.equal(report.reused, 1);
  assert.equal(report.fixedFindings, 1);
});

test('a recorded finding of an unchanged file is reported again without formatting it', async (t) => {
  const root = tree({ 'b.ts': 'bad;;\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const finding = { path: 'b.ts', line: 0, column: 0, rule: 'HFS_FORMAT', message: 'b.ts is not formatted by prettier; run `npm run format`' };
  const session = createFakeSession({ files: { 'b.ts': 'bad;;\n' }, records: { [FORMAT_FOLDER]: [{ path: 'b.ts', step: 'prettier', hash: hashText('bad;;\n'), findings: [finding] }] } });
  const prettier = fakePrettier();
  const { findings, report } = await runFormatFamily({ ...session, root }, { files: ['b.ts'], prettier });
  assert.deepEqual(prettier.checked, []);
  assert.equal(findings.length, 1);
  assert.equal(report.knownFindings, 1);
  assert.equal(report.newFindings, 0);
});

test('a list is cut in order, and the parts of a long one do not depend on the host', () => {
  assert.deepEqual(batches([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.equal(batches(Array.from({ length: 200 }, (_, i) => i)).length, Math.ceil(200 / FORMAT_BATCH));
  assert.deepEqual(batches(Array.from({ length: 4500 }, (_, i) => i), FORMAT_CHILD_FILES).map((part) => part.length), [2000, 2000, 500]);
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
  assert.deepEqual(asked.map(({ kind, label, cwd }) => [kind, label, cwd]), [['eslint', 'app check format 1/1', root]]);
  const short = await formatFindings({ repoRoot: root, files: list.slice(0, 101), execute });
  assert.deepEqual(short, parallel.slice(0, 3));
  assert.equal(asked.length, 1, 'a short list starts no child');
  fs.rmSync(path.join(root, 'node_modules', 'prettier'), { recursive: true });
  await assert.rejects(formatFindings({ repoRoot: root, files: list, execute }), { code: 'HFS_FORMAT_TOOL_MISSING' });
  await assert.rejects(formatFindings({ repoRoot: root, files: list, execute: async () => ({ status: 134, signal: null, stdout: '', stderr: 'heap' }) }), { code: 'HFS_NODE_INCOMPLETE' });
});
