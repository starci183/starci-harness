// A back end that keeps fixture packages of the author SDK (slot be.tests.fixtures.nivoos-package) leaves them out of both its programs: each is a program of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderTargets } from './index.mjs';
import type { AppSourceFacts, Presets } from './index.mjs';

const APP = {
  hfs: 3, kind: 'app', project: 'package-fixtures-proof', sides: {
    be: { apps: [{ name: 'api', kind: 'api' }], connections: [{ name: 'core', envPrefix: 'CORE_DB', owner: 'api', isolation: 'database' }] },
    fe: { grammar: 'core', apps: [{ name: 'web', kind: 'next' }], reads: ['be/contracts/'] },
  },
};
// reason: the presets and the source facts hold only what the two configs read, the names of the back end's files
const excluded = (files: string[], config: string): unknown => {
  const target = renderTargets(APP, {} as Presets, { source: { files, read: () => '' } as unknown as AppSourceFacts }).find((each) => each.path === config);
  return (JSON.parse(target?.content ?? '{}') as { exclude?: unknown }).exclude;
};
const TREES = ['node_modules', 'dist', 'src/tests/world', 'src/tests/integration', 'src/tests/e2e', 'src/tests/contract'];

test('fixture packages stand outside the programs of the back end', () => {
  const files = ['src/tests/fixtures/e2e/packages/shop/src/shop.package.ts'];
  assert.deepEqual(excluded(files, 'be/tsconfig.json'), [...TREES, 'src/tests/fixtures/e2e/packages']);
  assert.deepEqual(excluded(files, 'be/src/tests/tsconfig.json'), ['fixtures/e2e/packages']);
});

test('a back end without one excludes the test trees alone', () => {
  assert.deepEqual(excluded([], 'be/tsconfig.json'), TREES);
  assert.deepEqual(excluded([], 'be/src/tests/tsconfig.json'), []);
});
