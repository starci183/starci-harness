// The reads of a record name packages. Ours count by the content they ship, so a raise that changed no content judges nothing (DONE.md rows 5 to 7); a package of
// others counts by what the lockfile names, whose integrity is its content; a package of ours that says no content digest stays bound to its version.
import { keyWithReads, readsContext, readsOfData, readsJson } from '../cache/package-closure.mjs';
import { mkdtemp } from './helpers/tmpdir.mjs';
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const key = (t: TestContext, name: string, version: string, content?: string): string => {
  const root = mkdtemp(t, 'starci-reads-content-');
  const install = `node_modules/${name}`;
  fs.mkdirSync(path.join(root, install), { recursive: true });
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { [install]: { version, integrity: `sha512-${version}` } } }));
  fs.writeFileSync(path.join(root, install, 'package.json'), JSON.stringify({ name, version, ...(content === undefined ? {} : { starciContent: content }) }));
  return keyWithReads('base', { packages: [install], files: [] }, readsContext(root, () => undefined));
};

test('only the current shape can supply cached package reads', () => {
  const reads = { packages: [], files: [], entries: {} };
  assert.deepEqual(readsOfData({ reads: readsJson(reads) }), reads);
  assert.equal(readsOfData({ reads: { packages: [], files: [] } }), null);
  assert.equal(readsOfData({ reads: { ...reads, extra: [] } }), null);
  assert.equal(readsOfData({ reads: { ...reads, entries: { orphan: ['a.js'] } } }), null);
});

test('a raise of one of our packages that changed no content keeps the key of what read it; changed content moves it', (t) => {
  assert.equal(key(t, '@starci/common', '1.0.1', 'c1'), key(t, '@starci/common', '1.0.0', 'c1'));
  assert.notEqual(key(t, '@starci/common', '1.0.1', 'c2'), key(t, '@starci/common', '1.0.0', 'c1'));
});

test('a package of others, and one of ours that says no content digest, stay bound to what the lockfile names', (t) => {
  assert.notEqual(key(t, 'left', '1.0.1', 'c1'), key(t, 'left', '1.0.0', 'c1'));
  assert.notEqual(key(t, '@starci/common', '1.0.1'), key(t, '@starci/common', '1.0.0'));
});
