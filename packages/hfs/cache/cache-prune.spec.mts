// What a flush prunes from the committed cache: the files of a folder no family writes any more, and the records of paths the tree no longer holds in the
// folders the run did not rewrite (cache/prune.mts). A folder the run replaced is exact already; a current record of an existing path is never touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pathExists } from './prune.mjs';

test('a path exists when it is the root, a tracked file or a folder holding one', () => {
  const tree = ['be/src/a.ts', 'README.md'];
  assert.deepEqual(['.', 'be', 'be/src', 'be/src/a.ts', 'README.md'].map((file) => pathExists(file, tree)), [true, true, true, true, true]);
  assert.deepEqual(['b', 'be/src/b.ts', 'fe'].map((file) => pathExists(file, tree)), [false, false, false]);
});
