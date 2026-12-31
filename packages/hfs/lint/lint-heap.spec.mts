// The ESLint child of `starci app check` is `node <file>` with nothing before the file: its heap is the CLI's to set, and what node preloads for a bound run comes in NODE_OPTIONS.
import test from 'node:test';
import { nativeTestNode } from '../test/fixtures/heavy-node.mts';
import type { HeavyNodeRequest } from '../runtime/scripts/api/node/run-node.mjs';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempRoot } from '../runtime/engine/temp-root.mjs';
import { runLinter } from './run.mjs';
import { NODE_FLAGS } from '../runtime/scripts/lib/node-flags.mjs';

/** A side folder whose installed `eslint` is a stand-in reporting the node flags it was started with. */
function side(t: TestContext) {
  const root = fs.mkdtempSync(path.join(tempRoot(), 'hfs-lint-heap-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pkg = path.join(root, 'node_modules', 'eslint');
  fs.mkdirSync(path.join(pkg, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"side","private":true}');
  fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: 'eslint', version: '0.0.0', bin: { eslint: 'bin/eslint.js' } }));
  fs.writeFileSync(path.join(pkg, 'bin', 'eslint.js'), "process.stdout.write(JSON.stringify([{ filePath: 'a.ts', messages: [{ message: process.execArgv.join(' ') }] }])); process.exitCode = 1;\n");
  fs.writeFileSync(path.join(pkg, 'index.js'), "exports.ESLint = class { async lintFiles() { return [{ filePath: 'a.ts', errorCount: 1, messages: [{ message: process.execArgv.join(' ') }] }]; } };\n");
  return root;
}

test('the child is named by its file: no heap of the check, and the preload of a bound run in its environment', async (t) => {
  const asked: HeavyNodeRequest[] = [];
  const cwd = side(t);
  const linted = await runLinter({ cwd, pkg: 'eslint', bin: 'eslint', bound: cwd, args: ['--format', 'json', '.'] }, async (request) => { asked.push(request); return nativeTestNode(request); });
  const [request] = asked;
  assert.ok(path.isAbsolute(request?.args[0] ?? ''), 'the first word is the file node runs');
  assert.equal(linted.results?.[0].messages[0].message, NODE_FLAGS.join(' '), 'the child was started with no flag beyond those of every Node child');
  assert.match(String(request?.env?.['NODE_OPTIONS']), /--require "[^"\\]+bound-sys\.cjs"$/u);
  assert.equal(request?.env?.['STARCI_LINT_BOUND'], cwd);
});

test('valid-looking partial linter json is never a completed measurement after timeout or signal', async t => {
  const cwd = side(t);
  for (const result of [
    { status: null, signal: null, error: Object.assign(new Error('deadline'), { code: 'ETIMEDOUT' }) },
    { status: null, signal: 'SIGTERM' as const },
  ]) {
    await assert.rejects(runLinter({ cwd, pkg: 'eslint', bin: 'eslint', args: ['--format', 'json', '.'] }, async () => ({ ...result, stdout: '[]', stderr: '' })), { code: 'HFS_NODE_INCOMPLETE' });
  }
});
