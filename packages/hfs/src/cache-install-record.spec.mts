// An install behind its lock file judges nothing (cache/install-record.mts): a verdict stored then would stand after `npm ci`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type InstalledManifests, installDifference, installElsewhere, installRemedy } from '../cache/install-record.mjs';

type Places = Record<string, object>;

function app(t: { after(fn: () => void): void }, lock: Places, record?: Places): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'install-record-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'packages/ui': { version: '1.0.0' }, ...lock } }));
  if (record !== undefined) {
    fs.mkdirSync(path.join(root, 'node_modules'));
    fs.writeFileSync(path.join(root, 'node_modules', '.package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: record }));
    for (const [place, entry] of Object.entries(record)) {
      if ('link' in entry) continue;
      fs.mkdirSync(path.join(root, place), { recursive: true });
      fs.writeFileSync(path.join(root, place, 'package.json'), JSON.stringify(entry));
    }
  }
  return root;
}

const left = { version: '1.0.0', integrity: 'sha512-a' };
const linked = { resolved: 'packages/ui', link: true };

test('resident install checks reuse unchanged manifests and catch a same-size replacement and lock edits', t => {
  const deps = { 'node_modules/left': left };
  const root = app(t, deps, deps);
  const cache: InstalledManifests = new Map();
  const read = () => installDifference(root, cache);
  assert.equal(read(), null);
  assert.ok(cache.size > 0);
  const manifest = path.join(root, 'node_modules/left/package.json');
  const snapshot = fs.statSync(manifest);
  assert.equal(read(), null);
  fs.writeFileSync(manifest, JSON.stringify({ ...left, version: '2.0.0' }));
  fs.utimesSync(manifest, snapshot.atime, snapshot.mtime);
  assert.match(read() ?? '', /2\.0\.0/u);
  fs.writeFileSync(manifest, JSON.stringify(left));
  assert.equal(read(), null);
  fs.writeFileSync(path.join(root, 'node_modules/.package-lock.json'), '{}');
  assert.match(read() ?? '', /not installed/u);
});

test('matching npm records can still describe a newer package than the manifest on disk', (t) => {
  const place = 'be/node_modules/@demo/left';
  const lock = { [place]: { version: '1.0.1', integrity: 'sha512-b' } };
  const root = app(t, lock, lock);
  const manifest = path.join(root, place, 'package.json');
  fs.writeFileSync(manifest, '{"name":"@demo/left","version":"1.0.0"}');
  assert.match(installDifference(root) ?? '', /be\/node_modules\/@demo\/left is installed at 1\.0\.0, the lock file names 1\.0\.1/u);
  fs.writeFileSync(manifest, '{"name":"@demo/left","version":"1.0.1"}');
  assert.equal(installDifference(root), null);
});

test('even an optional package recorded as installed needs a readable manifest with the expected version', (t) => {
  const lock = { 'node_modules/left': { ...left, optional: true } };
  const root = app(t, lock, lock);
  const manifest = path.join(root, 'node_modules', 'left', 'package.json');
  for (const text of ['{}', '{', 'null']) {
    fs.writeFileSync(manifest, text);
    assert.match(installDifference(root) ?? '', /node_modules\/left/u);
  }
  fs.unlinkSync(manifest);
  assert.match(installDifference(root) ?? '', /node_modules\/left/u);
  assert.equal(installDifference(app(t, lock, {})), null);
});

test('an install its lock file names is no difference: links, another platform\'s optional package and nested places', (t) => {
  const lock = { 'node_modules/left': left, 'node_modules/@demo/ui': linked, 'node_modules/fsevents': { version: '2.0.0', optional: true }, 'fe/node_modules/left': { version: '2.0.0' } };
  assert.equal(installDifference(app(t, lock, { 'node_modules/left': left, 'node_modules/@demo/ui': linked, 'fe/node_modules/left': { version: '2.0.0' } })), null);
});

test('a raised lock file, a missing package, one the lock file dropped, or no record at all is a difference', (t) => {
  assert.match(installDifference(app(t, { 'node_modules/left': { version: '1.0.1', integrity: 'sha512-b' } }, { 'node_modules/left': left })) ?? '', /node_modules\/left is installed at 1\.0\.0, the lock file names 1\.0\.1/u);
  assert.match(installDifference(app(t, { 'node_modules/left': left }, { 'node_modules/left': { ...left, integrity: 'sha512-other' } })) ?? '', /node_modules\/left/u);
  assert.match(installDifference(app(t, { 'node_modules/left': left }, {})) ?? '', /is not installed/u);
  assert.match(installDifference(app(t, { 'node_modules/left': left }, { 'node_modules/left': left, 'node_modules/gone': left })) ?? '', /no longer names it/u);
  assert.match(installDifference(app(t, { 'node_modules/left': left })) ?? '', /no record of an install/u);
});

test('a tree with no lock file, or one that installs nothing, has nothing to differ from', (t) => {
  assert.equal(installDifference(app(t, {})), null);
});

test('the message names the first packages with both versions, and never sends npm ci through a linked node_modules', (t) => {
  const many = Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((name) => [`node_modules/${name}`, { version: '2.0.0' }]));
  const behind = app(t, many, Object.fromEntries(Object.keys(many).map((place) => [place, { version: '1.0.0' }])));
  assert.match(installDifference(behind) ?? '', /^node_modules\/a is installed at 1\.0\.0, the lock file names 2\.0\.0;.*; and 2 more$/u);
  assert.match(installRemedy(behind), /^run npm ci/u);
  const borrowed = app(t, {});
  fs.symlinkSync(path.join(behind, 'node_modules'), path.join(borrowed, 'node_modules'), 'junction');
  assert.match(installRemedy(borrowed), /is a link to .*: npm ci would write into it/u);
});

test('the same content from another registry is no difference', (t) => {
  assert.equal(installDifference(app(t, { 'node_modules/left': { ...left, resolved: 'https://registry.npmjs.org/left.tgz' } }, { 'node_modules/left': { ...left, resolved: 'http://127.0.0.1:4873/left.tgz' } })), null);
});

test('an install is another tree\'s when node_modules or a workspace link leads out of the app', (t) => {
  const link = { 'node_modules/ui': { link: true, resolved: 'packages/ui' } };
  const own = app(t, link, link);
  fs.mkdirSync(path.join(own, 'packages', 'ui'), { recursive: true });
  fs.symlinkSync(path.join(own, 'packages', 'ui'), path.join(own, 'node_modules', 'ui'), 'junction');
  assert.equal(installElsewhere(own), null);
  const borrowed = app(t, link);
  fs.symlinkSync(path.join(own, 'node_modules'), path.join(borrowed, 'node_modules'), 'junction');
  assert.match(installElsewhere(borrowed) ?? '', /^node_modules is a link to /u);
  const crossed = app(t, link, link);
  fs.mkdirSync(path.join(crossed, 'packages', 'ui'), { recursive: true });
  fs.symlinkSync(path.join(own, 'packages', 'ui'), path.join(crossed, 'node_modules', 'ui'), 'junction');
  assert.match(installElsewhere(crossed) ?? '', /^node_modules\/ui leads to .*, not to packages\/ui of this app$/u);
});
