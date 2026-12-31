// What a run read, as the key of a record holds it (package-closure.mts): the installs and the app files behind the paths a tool named, and the lockfile closure of manifests.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { installOf, keyWithReads, lockClosure, readsContext, readsOfPaths } from './package-closure.mjs';
import { mkdtemp } from '../test/helpers/tmpdir.mjs';

type Install = { version: string; dependencies?: Record<string, string> };

/** An app on disk: its files, and a lockfile of `installs` (install path to version and dependencies). */
function app(t: { after(fn: () => void): void }, files: Record<string, string>, installs: Record<string, Install>): string {
  const root = mkdtemp(t, 'starci-precise-keys-');
  write(root, files);
  lock(root, installs);
  return root;
}

function write(root: string, files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
}

function lock(root: string, installs: Record<string, Install>): void {
  const packages = { '': { name: 'demo' }, ...Object.fromEntries(Object.entries(installs).map(([key, install]) => [key, { ...install, integrity: `sha512-${install.version}` }])) };
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages }));
}

test('reads reduce paths to installs and app files, and a key moves with a read package or file only', (t) => {
  assert.equal(installOf('node_modules/@nestjs/core/index.js'), 'node_modules/@nestjs/core');
  assert.equal(installOf('be/node_modules/x/node_modules/@s/y/lib/a.js'), 'be/node_modules/x/node_modules/@s/y');
  assert.equal(installOf('be/src/a.ts'), null);
  const root = app(t, { 'be/src/a.ts': 'a\n', 'packages/ui/index.ts': 'ui\n' }, { 'node_modules/x': { version: '1.0.0' }, 'node_modules/y': { version: '1.0.0' } });
  const reads = readsOfPaths(root, [path.join(root, 'node_modules/x/index.js'), path.join(root, 'be/src/a.ts'), path.join(root, 'packages/ui/index.ts'), path.join(path.dirname(root), 'elsewhere.js')], (file) => file.startsWith('be/'));
  assert.deepEqual(reads, { packages: ['node_modules/x'], files: ['packages/ui/index.ts'] }, 'a covered file and a path outside the app are not reads');
  const key = (): string => keyWithReads('base', reads, readsContext(root, () => undefined));
  const first = key();
  lock(root, { 'node_modules/x': { version: '1.0.0' }, 'node_modules/y': { version: '2.0.0' } });
  assert.equal(key(), first, 'a package it did not read');
  lock(root, { 'node_modules/x': { version: '1.0.1' }, 'node_modules/y': { version: '2.0.0' } });
  assert.notEqual(key(), first, 'a package it read');
  const second = key();
  write(root, { 'packages/ui/index.ts': 'ui 2\n' });
  assert.notEqual(key(), second, 'a file it read');
});

test('the lockfile closure of manifests follows dependencies transitively and leaves the rest out', (t) => {
  const root = app(t, { 'package.json': JSON.stringify({ devDependencies: { turbo: '2' } }), 'be/package.json': JSON.stringify({ dependencies: { '@nestjs/core': '11' }, devDependencies: { typescript: '5' } }) }, {
    'node_modules/turbo': { version: '2.0.0' },
    'node_modules/@nestjs/core': { version: '11.0.0', dependencies: { tslib: '^2' } },
    'node_modules/tslib': { version: '2.8.1' },
    'node_modules/typescript': { version: '5.9.3' },
    'node_modules/react': { version: '19.0.0' },
  });
  assert.deepEqual(lockClosure(root, ['be/package.json']), ['node_modules/@nestjs/core', 'node_modules/tslib', 'node_modules/typescript']);
  assert.deepEqual(lockClosure(root, ['package.json', 'be/package.json']).length, 4);
});

test('a package loaded from outside the app makes the reads unknown', (t) => {
  const root = app(t, { 'be/src/a.ts': 'a\n' }, {});
  const elsewhere = path.join(path.dirname(root), 'another-tree', 'node_modules', 'x', 'index.js');
  assert.equal(readsOfPaths(root, [path.join(root, 'be/src/a.ts'), elsewhere]), null);
});
