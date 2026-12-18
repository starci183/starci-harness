import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPOSITORY, compiles, pkg, workspace } from './esm-fixture.ts';
import type { Files } from './esm-fixture.ts';

/**
 * The packages of the hand-kept list this preset used to carry (`ESM_ONLY_DEPENDENCIES`, deleted: detection is the only mechanism). Each must be found from its own package.json.
 * The @starci ones are read from this repository's packages/<name>/package.json and the test fails when one is missing. The third-party ones are not installed in this
 * repository's tree, so each keeps the real package.json shape (type, main, exports) of the version named beside it, copied from the install of packages/kubernetes, auth and bus.
 */
const THIRD_PARTY: ReadonlyArray<{ name: string; version: string; esmOnly: boolean; shape: Record<string, unknown> }> = [
  { name: 'jose', version: '6.2.12', esmOnly: true, shape: { type: 'module', main: './dist/webapi/index.js', exports: { '.': { types: './dist/types/index.d.ts', default: './dist/webapi/index.js' }, './key/import': { types: './dist/types/key/import.d.ts', default: './dist/webapi/key/import.js' }, './jwks/remote': { types: './dist/types/jwks/remote.d.ts', default: './dist/webapi/jwks/remote.js' } } } },
  { name: 'openid-client', version: '6.9.1', esmOnly: true, shape: { type: 'module', main: './build/index.js', exports: { '.': { types: './build/index.d.ts', default: './build/index.js' }, './passport': { types: './build/passport.d.ts', default: './build/passport.js' }, './package.json': './package.json' } } },
  { name: 'oauth4webapi', version: '3.8.9', esmOnly: true, shape: { type: 'module', main: './build/index.js', exports: { '.': { types: './build/index.d.ts', default: './build/index.js' }, './package.json': './package.json' } } },
  { name: '@kubernetes/client-node', version: '1.4.0', esmOnly: true, shape: { type: 'module', main: 'dist/index.js' } },
  // nats 2.x is a CommonJS package (no type, main index.js whose source is "use strict" CommonJS): jest loads it as it is, so detection rightly leaves it alone
  { name: 'nats', version: '2.29.3', esmOnly: false, shape: { main: 'index.js' } },
];

/** The @starci packages of the old list, and whether each is ESM-only for a `require`: `common` ships a CommonJS build under dist/cjs (its own package.json says so), the rest ESM only. */
const STARCI: ReadonlyArray<{ name: string; esmOnly: boolean }> = [
  { name: 'ai-router', esmOnly: true },
  { name: 'auth', esmOnly: true },
  { name: 'object-storage', esmOnly: true },
  { name: 'mail', esmOnly: true },
  { name: 'bus', esmOnly: true },
  { name: 'nest-kit', esmOnly: true },
  { name: 'common', esmOnly: false },
  { name: 'seed', esmOnly: true },
  { name: 'kubernetes', esmOnly: true },
  { name: 'swarm', esmOnly: true },
];

test('every package of the old hand-kept list is judged from its own package.json: ESM-only ones are detected, the CommonJS ones (nats 2.x, @starci/common\'s dist/cjs) are rightly left alone', (t) => {
  const files: Files = {};
  for (const { name, shape } of THIRD_PARTY) Object.assign(files, pkg('be', name, shape));
  for (const { name } of STARCI) {
    const manifest = path.join(REPOSITORY, 'packages', name, 'package.json');
    assert.ok(fs.existsSync(manifest), `@starci/${name} is not in this repository: ${manifest}`);
    Object.assign(files, pkg('be', `@starci/${name}`, JSON.parse(fs.readFileSync(manifest, 'utf8')) as Record<string, unknown>));
  }
  // the build of @starci/common writes this next to its CommonJS files (packages/common/scripts/build-entries.ts)
  files['be/node_modules/@starci/common/dist/cjs/package.json'] = { type: 'commonjs' };
  const { be } = workspace(t, files);
  const compiled = compiles(be);
  for (const { name, version, esmOnly } of THIRD_PARTY) assert.equal(compiled(`/a/be/node_modules/${name}/dist/index.js`), esmOnly, `${name}@${version}`);
  for (const { name, esmOnly } of STARCI) assert.equal(compiled(`/a/be/node_modules/@starci/${name}/dist/index.js`), esmOnly, `@starci/${name}`);
  assert.equal(compiled('/a/be/node_modules/@starci/common/dist/cjs/index.js'), false, 'the CommonJS build of @starci/common is loaded as it is');
});

test('the build of @starci/common writes the package.json that marks dist/cjs as CommonJS (what its detection relies on)', () => {
  const entries = fs.readFileSync(path.join(REPOSITORY, 'packages', 'common', 'scripts', 'build-entries.ts'), 'utf8');
  assert.match(entries, /dist\/cjs\/package\.json.*commonjs/);
});
