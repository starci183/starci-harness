// Proof of what the unit specs keep: a record reads back whole, one that does not read is no answer, worktrees share the folder, and old files go.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSpecStore, packSource, readSpecRecord, repositoryId, sourcesOf, specRecord, specStoreFolder, unpackSource, UNUSED_MS, type SourceItems, type SpecHead } from './spec-store.mjs';

const tempDir = (t: { after(fn: () => void): void }): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-store-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const asText = (a: unknown, b: unknown): number => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1);
/** Whole lines, as the preset writes them: sorted by their JSON text. */
const lines = (rows: readonly (readonly [number, number, number])[]): SourceItems => ({
  s: rows.map(([line, long, flag]) => [line, 0, line, long, flag]).sort(asText),
  f: [['make', [1, 0, 1, 9], [1, 0, 12, 1], 1]], b: [['branch', [2, 0, 9, 1], [[[2, 0, 9, 1], 0]]]],
});
const head = (over: Partial<SpecHead> = {}): SpecHead => ({ spec: 'be/src/a.spec.ts', key: 'k1', reads: { packages: ['node_modules/x'], files: ['be/data.json'] }, probes: { 'be/none.json': 'none' }, alone: false, ...over });
const L = 'l'.repeat(64);

test('the compact form gives back the very items, in their order', () => {
  const items = lines([[1, 20, 1], [2, 0, 1], [3, 7, 0], [9, 1, 0], [10, 4, 0], [11, 5, 1], [100, 3, 1]]);
  const packed = packSource(items);
  assert.deepEqual('l' in packed && packed.l.at, [1, 3, 9, 3, 100, 1]);
  assert.deepEqual('l' in packed && packed.l.missed, [3, 1, 9, 2]);
  assert.equal(JSON.stringify(unpackSource(packed)), JSON.stringify(items));
});

test('statements that are no whole lines are kept as they are', () => {
  for (const s of [[[1, 2, 3, 4, 1]], [[1, 0, 1, 5, 1], [1, 0, 1, 6, 0]], [[1, 0, 1, 5, 3]], [['odd']], 'odd']) {
    const items = { s, f: [], b: [] } as unknown as SourceItems;
    assert.equal(packSource(items), items);
  }
});

test('a record is found by its closure key and reads back whole', (t) => {
  const store = createSpecStore(path.join(tempDir(t), 'unit-specs'));
  assert.deepEqual(store.candidates(L), []);
  const sources = { 'be/src/a.ts': lines([[1, 20, 1], [2, 5, 0]]) };
  assert.equal(store.write(L, specRecord(head({ alone: true }), sources)), true);
  assert.equal(store.write(L, specRecord(head({ key: 'k2' }), {})), true);
  const found = store.candidates(L);
  assert.deepEqual(found.map((record) => record.key).sort(), ['k1', 'k2']);
  const first = found.find((record) => record.key === 'k1');
  assert.ok(first);
  const { bytes: _bytes, ...rest } = first;
  assert.deepEqual(rest, head({ alone: true }));
  assert.equal(JSON.stringify(sourcesOf(first)), JSON.stringify(sources));
  store.drop(L, first);
  assert.deepEqual(store.candidates(L).map((record) => record.key), ['k2']);
});

test('a file that does not read, or stands under another key, is no answer and goes', (t) => {
  const store = createSpecStore(tempDir(t));
  const whole = specRecord(head(), {});
  store.write(L, whole);
  const at = path.join(store.folder, L);
  fs.writeFileSync(path.join(at, 'k2.json.gz'), whole.bytes);
  fs.writeFileSync(path.join(at, 'k3.json.gz'), whole.bytes.subarray(0, 20));
  fs.writeFileSync(path.join(at, 'k4.json.gz'), '');
  assert.deepEqual(store.candidates(L).map((record) => record.key), ['k1']);
  assert.deepEqual(fs.readdirSync(at), ['k1.json.gz']);
  assert.equal(readSpecRecord(specRecord(head({ probes: { a: 'file' } as never }), {}).bytes), undefined);
  assert.equal(readSpecRecord(specRecord(head({ reads: { packages: [1], files: [] } as never }), {}).bytes), undefined);
});

test('a disk that refuses is no failure', (t) => {
  const file = path.join(tempDir(t), 'a-file');
  fs.writeFileSync(file, '');
  const store = createSpecStore(file), record = specRecord(head(), {});
  assert.equal(store.write(L, record), false);
  store.used(L, record);
  store.drop(L, record);
  store.sweep();
  assert.deepEqual(store.candidates(L), []);
});

test('what no run used for long goes, and so does what a killed run left', (t) => {
  const store = createSpecStore(tempDir(t));
  const old = specRecord(head({ key: 'old' }), {}), kept = specRecord(head({ key: 'kept' }), {}), alone = 'm'.repeat(64);
  store.write(L, old);
  store.write(L, kept);
  store.write(alone, old);
  const at = (local: string, name: string): string => path.join(store.folder, local, name);
  const past = new Date(Date.now() - UNUSED_MS - 60_000);
  for (const file of [at(L, 'old.json.gz'), at(L, 'kept.json.gz'), at(alone, 'old.json.gz')]) fs.utimesSync(file, past, past);
  fs.writeFileSync(at(L, 'half.json.gz.1.tmp'), '');
  fs.utimesSync(at(L, 'half.json.gz.1.tmp'), past, past);
  fs.writeFileSync(at(L, 'now.json.gz.2.tmp'), '');
  store.used(L, kept);
  store.sweep();
  assert.deepEqual(fs.readdirSync(at(L, '')).sort(), ['kept.json.gz', 'now.json.gz.2.tmp']);
  assert.deepEqual(fs.readdirSync(store.folder), [L]);
});

test('the worktrees of a repository share one folder; another repository and an app outside git have their own', (t) => {
  const base = tempDir(t), one = path.join(base, 'one'), two = path.join(base, 'two'), other = path.join(base, 'other'), none = path.join(base, 'none');
  for (const dir of [one, other, none]) fs.mkdirSync(dir);
  const git = (cwd: string, ...args: string[]): void => void execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.hooksPath=', ...args], { cwd, stdio: 'ignore' });
  for (const dir of [one, other]) { git(dir, 'init', '-q'); git(dir, 'commit', '-qm', 'first', '--allow-empty'); }
  git(one, 'worktree', 'add', '-q', '-b', 'lane', two);
  const env = { STARCI_CACHE_HOME: path.join(base, 'home') };
  assert.equal(specStoreFolder(one, env), specStoreFolder(two, env));
  assert.match(path.relative(path.join(base, 'home'), specStoreFolder(one, env)).replaceAll('\\', '/'), /^one-[0-9a-f]{12}\/unit-specs$/u);
  assert.equal(new Set([one, other, none].map(repositoryId)).size, 3);
});
