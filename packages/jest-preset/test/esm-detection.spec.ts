import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { compiles, patterns, pkg, workspace, write } from './esm-fixture.ts';

test('a non-hoisted ESM dependency, and one hoisted to the workspace root, are compiled; a CommonJS package beside or inside them is not', (t) => {
  const { be } = workspace(t, {
    ...pkg('be', 'dep', { main: 'index.js' }),
    ...pkg('be/node_modules/dep', 'nested-esm', { type: 'module' }),
    ...pkg('be/node_modules/dep/node_modules/nested-esm', 'cjs-inner', {}),
    ...pkg('.', 'hoisted-esm', { type: 'module' }),
    ...pkg('be', '@scope/scoped-esm', { type: 'module' }),
    ...pkg('be/node_modules/@scope/scoped-esm', 'cjs-in-esm', { main: 'index.js' }),
  });
  const compiled = compiles(be);
  assert.equal(compiled('/a/be/node_modules/dep/node_modules/nested-esm/index.js'), true, 'nested under a CommonJS dependency');
  assert.equal(compiled('/a/be/node_modules/dep/index.js'), false, 'the CommonJS parent');
  assert.equal(compiled('/a/node_modules/hoisted-esm/index.js'), true, 'in the workspace root');
  assert.equal(compiled('/a/be/node_modules/@scope/scoped-esm/dist/index.js'), true, 'scoped');
  assert.equal(compiled('C:\\a\\be\\node_modules\\@scope\\scoped-esm\\dist\\index.js'), true, 'scoped on Windows');
  assert.equal(compiled('/a/be/node_modules/dep/node_modules/nested-esm/node_modules/cjs-inner/index.js'), false, 'a CommonJS package inside an ESM one');
  assert.equal(compiled('/a/be/node_modules/@scope/scoped-esm/node_modules/cjs-in-esm/index.js'), false, 'a CommonJS package inside a scoped ESM one');
});

test('an .mjs file of an ESM-only package is compiled like a .js file', (t) => {
  const { be } = workspace(t, { ...pkg('be', 'mjs-pkg', { main: './index.mjs' }) });
  const compiled = compiles(be);
  assert.equal(compiled('/a/be/node_modules/mjs-pkg/index.mjs'), true);
  assert.equal(compiled('/a/be/node_modules/mjs-pkg/index.cjs'), false);
});

test('ESM is read from the entry a require reaches, by its target file: .mjs is ESM, .cjs is CommonJS, .js follows the type that governs it, under require, default or a plain string', (t) => {
  const esm = {
    'import-only': { exports: { '.': { import: './index.js' } } },
    'mjs-main': { main: './index.mjs' },
    'type-module-main': { type: 'module', main: './index.js' },
    'type-module-default': { type: 'module', exports: { '.': { default: './index.js' } } },
    'default-mjs': { exports: { '.': { default: './index.mjs' } } },
    'require-mjs': { exports: { '.': { require: './index.mjs' } } },
    'string-mjs': { exports: './index.mjs' },
    'string-type-module': { type: 'module', exports: './index.js' },
    'array-mjs': { exports: { '.': ['./index.mjs'] } },
    'node-default-mjs': { exports: { '.': { node: { default: './index.mjs' } } } },
  };
  const cjs = {
    'cjs-plain': { main: './index.js' },
    'cjs-no-main': {},
    'cjs-default': { exports: { '.': { default: './index.js' } } },
    'import-default-cjs': { exports: { import: './index.mjs', default: './index.js' } },
    'dual': { type: 'module', exports: { '.': { import: './index.js', require: './index.cjs' } } },
    'dual-nested': { exports: { '.': { node: { require: './index.cjs', import: './index.mjs' } } } },
    'require-cjs-file': { type: 'module', exports: { require: './index.cjs', default: './index.js' } },
    'default-cjs-file': { type: 'module', exports: { '.': { default: './index.cjs' } } },
    'string-cjs-file': { type: 'module', exports: './index.cjs' },
    'types-only-subpath': { exports: { '.': { default: './index.js' }, './types': { types: './types.d.ts' } } },
    'mjs-main-with-require': { main: './index.mjs', exports: { require: './index.cjs', import: './index.mjs' } },
  };
  const { be } = workspace(t, Object.fromEntries(Object.entries({ ...esm, ...cjs }).flatMap(([name, fields]) => Object.entries(pkg('be', name, fields)))));
  const compiled = compiles(be);
  for (const name of Object.keys(esm)) assert.equal(compiled(`/a/be/node_modules/${name}/index.js`), true, `${name} is ESM-only`);
  for (const name of Object.keys(cjs)) assert.equal(compiled(`/a/be/node_modules/${name}/index.js`), false, `${name} loads as CommonJS`);
});

test('a .js target under a nested package.json is judged by that package.json: dist/cjs of a "type": "module" package is CommonJS, dist/esm of a CommonJS package is ESM', (t) => {
  const { be } = workspace(t, {
    ...pkg('be', 'dual-dirs', { type: 'module', exports: { '.': { require: './dist/cjs/index.js', import: './dist/esm/index.js' } } }),
    'be/node_modules/dual-dirs/dist/cjs/package.json': { type: 'commonjs' },
    ...pkg('be', 'esm-dir', { exports: { '.': { default: './dist/esm/index.js' } } }),
    'be/node_modules/esm-dir/dist/esm/package.json': { type: 'module' },
  });
  const compiled = compiles(be);
  assert.equal(compiled('/a/be/node_modules/dual-dirs/dist/cjs/index.js'), false);
  assert.equal(compiled('/a/be/node_modules/esm-dir/dist/esm/index.js'), true);
});

test('each subpath is judged alone: an import-only subpath makes the package compiled although "." has a require entry', (t) => {
  const { be } = workspace(t, {
    ...pkg('be', 'mixed', { exports: { '.': { require: './index.cjs', import: './index.mjs' }, './esm-only': { import: './esm-only.mjs' }, './package.json': './package.json' } }),
    ...pkg('be', 'all-dual', { exports: { '.': { require: './index.cjs', import: './index.mjs' }, './sub': { require: './sub.cjs', import: './sub.mjs' } } }),
  });
  const compiled = compiles(be);
  assert.equal(compiled('/a/be/node_modules/mixed/esm-only.mjs'), true);
  assert.equal(compiled('/a/be/node_modules/all-dual/index.cjs'), false);
});

test('package names are escaped and the run builds one alternation: socket.io does not match socketXio', (t) => {
  const { be } = workspace(t, {
    ...pkg('be', 'socket.io', { type: 'module' }),
    ...pkg('be', 'c++-lib', { type: 'module' }),
    ...pkg('be', '@a.b/pkg+x', { type: 'module' }),
  });
  const { transform, ignore } = patterns(be);
  const compiled = compiles(be);
  assert.equal(compiled('/a/be/node_modules/socket.io/index.js'), true);
  assert.equal(compiled('/a/be/node_modules/socketXio/index.js'), false);
  assert.equal(compiled('/a/be/node_modules/c++-lib/index.js'), true);
  assert.equal(compiled('/a/be/node_modules/@a.b/pkg+x/index.js'), true);
  assert.equal(compiled('/a/be/node_modules/@aXb/pkg+x/index.js'), false);
  for (const pattern of [transform, ignore]) {
    assert.equal(pattern.split(String.raw`socket\.io`).length - 1, 1, 'the name is in the pattern once');
    assert.equal(pattern.split('(?:').length - 1 <= 2, true, 'one alternation, not one group per package');
  }
});

test('an install with no ESM-only package compiles nothing and skips every node_modules file', (t) => {
  const { be } = workspace(t, { ...pkg('be', 'cjs-only', { main: 'index.js' }) });
  const compiled = compiles(be);
  assert.equal(compiled('/a/be/node_modules/cjs-only/index.js'), false);
  assert.equal(new RegExp(patterns(be).ignore).test('/a/be/node_modules/cjs-only/index.js'), true);
});

test('the scan is cached by the lockfile content under node_modules/.cache/starci-jest-preset: read while it is the same, redone when it changes, never written without one', (t) => {
  const { be } = workspace(t, { ...pkg('be', 'esm-a', { type: 'module' }), 'be/package-lock.json': { lockfileVersion: 3, packages: { one: {} } } });
  const cacheDir = path.join(be, 'node_modules', '.cache', 'starci-jest-preset');
  assert.equal(compiles(be)('/a/be/node_modules/esm-a/index.js'), true);
  const [entry] = fs.readdirSync(cacheDir);
  assert.ok(entry, 'a cache file is written');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(cacheDir, entry), 'utf8')), ['esm-a']);

  // same lockfile: the cache is read, a package installed since is not scanned
  write(be, pkg('', 'esm-b', { type: 'module' }));
  assert.equal(compiles(be)('/a/be/node_modules/esm-b/index.js'), false, 'the cached scan is used while the lockfile is the same');

  // the lockfile changes (an install): a new key, a fresh scan that finds the new package
  fs.writeFileSync(path.join(be, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { two: {} } }));
  assert.equal(compiles(be)('/a/be/node_modules/esm-b/index.js'), true, 'the package added with the new lockfile is detected');
  assert.equal(compiles(be)('/a/be/node_modules/esm-a/index.js'), true);
  assert.equal(fs.readdirSync(cacheDir).length, 2, 'one cache file per lockfile content');

  // a damaged cache is scanned again
  for (const file of fs.readdirSync(cacheDir)) fs.writeFileSync(path.join(cacheDir, file), '{not json');
  assert.equal(compiles(be)('/a/be/node_modules/esm-b/index.js'), true, 'a damaged cache is no cache');
});

test('a back end without a lockfile is scanned every time and writes no cache', (t) => {
  const { be } = workspace(t, { ...pkg('be', 'esm-a', { type: 'module' }) });
  assert.equal(compiles(be)('/a/be/node_modules/esm-a/index.js'), true);
  write(be, pkg('', 'esm-b', { type: 'module' }));
  assert.equal(compiles(be)('/a/be/node_modules/esm-b/index.js'), true, 'a package installed since is seen at once');
  assert.equal(fs.existsSync(path.join(be, 'node_modules', '.cache')), false);
});
