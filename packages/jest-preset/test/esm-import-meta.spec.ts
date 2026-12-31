import test from 'node:test';
import assert from 'node:assert/strict';
import { jestLoad, pkg, workspace } from './esm-fixture.ts';

test('import.meta in an ESM-only dependency is rewritten', async (t) => {
  const { root } = workspace(t, {
    ...pkg('be', 'meta-esm', { type: 'module', main: './index.js' }),
    'be/node_modules/meta-esm/index.js': 'import { createRequire } from "node:module";\nexport const here = import.meta.url;\nexport const dir = import.meta.dirname;\nexport const req = createRequire(import.meta.url);\n',
  });
  const result = await jestLoad(root, ['meta-esm']);
  assert.equal(result.status, 0, result.output);
});
