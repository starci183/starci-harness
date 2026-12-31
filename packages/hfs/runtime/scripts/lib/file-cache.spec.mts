import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileCache } from './file-cache.mjs';
import { fileURLToPath } from 'node:url';
import { declaredPackagesHfsView } from '../hfs/slot/view.mjs';
import { loadSlotManifest } from '../hfs/slot/slots.mjs';

const folder = (t: { after: (done: () => void) => void }): string => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-file-cache-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
};

test('a kept value is made again when a file it was read from is written, made or removed', (t) => {
  const file = path.join(folder(t), 'theme.css');
  const cache = fileCache<string>();
  let made = 0;
  const read = (): string => cache.read('theme', () => [file], () => { made += 1; return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : 'none'; });
  assert.equal(read(), 'none');
  assert.equal(read(), 'none');
  assert.equal(made, 1);
  fs.writeFileSync(file, 'one');
  assert.equal(read(), 'one');
  fs.writeFileSync(file, 'three');
  assert.equal(read(), 'three');
  fs.writeFileSync(file, 'one');
  assert.equal(read(), 'one');
  fs.rmSync(file);
  assert.equal(read(), 'none');
});

test('within a marked lint run a value is looked at once, and the next run looks again', (t) => {
  const file = path.join(folder(t), 'theme.css');
  const marks = globalThis as unknown as Record<symbol, unknown>;
  const run = Symbol.for('starci.lint-run');
  t.after(() => { delete marks[run]; });
  const cache = fileCache<string>();
  const read = (): string => cache.read('theme', () => [file], () => fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, 'one');
  marks[run] = 'first';
  assert.equal(read(), 'one');
  fs.writeFileSync(file, 'three');
  assert.equal(read(), 'one');
  marks[run] = 'second';
  assert.equal(read(), 'three');
});

test('the view of the root packages reads a package contract again when its manifest moves, in both directions', (t) => {
  const root = folder(t);
  const declaration = { hfs: loadSlotManifest().major, kind: 'app', project: 'demo', sides: { be: { apps: [{ name: 'api', kind: 'api', contract: 'rest' }], kinds: ['api'] }, packages: {} } };
  const view = declaredPackagesHfsView({ runtimeRoot: fileURLToPath(new URL('../..', import.meta.url)), declaration, repoRoot: root, side: 'be' });
  const manifest = path.join(root, 'packages', 'sdk', 'package.json');
  const contract = () => view.packageContract?.(path.join(root, 'packages', 'sdk', 'src', 'index.ts'));
  fs.mkdirSync(path.dirname(manifest), { recursive: true });
  const outcome = { name: 'AgentResult', file: 'src/outcome.ts' };
  fs.writeFileSync(manifest, '{}');
  assert.deepEqual(contract(), {});
  fs.writeFileSync(manifest, JSON.stringify({ starci: { outcome } }));
  assert.deepEqual(contract(), { outcome: { name: 'AgentResult', file: 'packages/sdk/src/outcome.ts' } });
  fs.writeFileSync(manifest, '{}');
  assert.deepEqual(contract(), {});
});
