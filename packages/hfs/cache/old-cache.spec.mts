// The first check of an app removes what its steps used to keep in the commit, reads none of it, and leaves the reference data of the quality services.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mkdtemp } from '../test/helpers/tmpdir.mjs';
import { removeOldCache } from './old-cache.mjs';

const CACHE = '.starcistacks/cache';
const put = (root: string, ...files: string[]): void => {
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(root, CACHE, file)), { recursive: true });
    fs.writeFileSync(path.join(root, CACHE, file), 'not even a record\n');
  }
};
const left = (root: string): string[] => fs.existsSync(path.join(root, CACHE))
  ? fs.readdirSync(path.join(root, CACHE), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => path.relative(path.join(root, CACHE), path.join(entry.parentPath, entry.name)).split(path.sep).join('/')).sort()
  : [];

test('the records of the unit specs and of every step that keeps nothing are gone, the quality baselines and what is still written stay', (t) => {
  const root = mkdtemp(t, 'starci-old-cache-');
  const stay = ['codecov-baseline/a.jsonl', 'fingerprint.jsonl', 'lint/be/src.jsonl', 'sonar-baseline/a.jsonl'];
  put(root, ...stay, 'check/hfs/be.jsonl', 'test-coverage/be/src.jsonl', 'test-coverage/be/deep/x.jsonl', 'test/e2e/be.jsonl', 'check/types/root.jsonl', 'check/build/root.jsonl', 'note.txt');
  assert.equal(removeOldCache(root), 7);
  assert.deepEqual(left(root), stay);
  assert.equal(fs.existsSync(path.join(root, CACHE, 'test-coverage')), false);
  assert.equal(removeOldCache(root), 0, 'a second run finds nothing');
});

test('an app without the folder, or with old records alone, is left without one', (t) => {
  const root = mkdtemp(t, 'starci-old-cache-');
  assert.equal(removeOldCache(root), 0);
  put(root, 'check/types/root.jsonl', 'test-coverage/be.jsonl');
  assert.equal(removeOldCache(root), 2);
  assert.equal(fs.existsSync(path.join(root, CACHE)), false);
});
