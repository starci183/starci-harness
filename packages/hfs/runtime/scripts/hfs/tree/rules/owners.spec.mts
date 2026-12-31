import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../test/helpers/tree-fixture.mjs';
import { OWNER_RULES } from './owners.mjs';

test('another owner is entered through its entry, and the file that goes past it is told, not the ones behind it', (t) => {
  assert.deepEqual(said(judged(t, OWNER_RULES, { files: {
    'src/modules/domain/orders/index.ts': "export { save } from './save';\n",
    'src/modules/domain/orders/save.ts': "import { inner } from './inner';\nexport const save = inner;\n",
    'src/modules/domain/orders/inner.ts': 'export const inner = 1;\n',
    'src/features/api/good/index.ts': "export { save } from '@modules/domain/orders';\n",
    'src/features/api/bad/index.ts': "export { held } from './held';\n",
    'src/features/api/bad/held.ts': "export { inner as held } from '../../../modules/domain/orders/inner';\n",
  } })), ['ARCH_OWNER_EXPORT_BYPASS src/features/api/bad/held.ts:1']);
});

test('an import its tier refuses is not told of the entry too', (t) => {
  assert.deepEqual(said(judged(t, OWNER_RULES, { files: {
    'src/modules/domain/orders/index.ts': "export { save } from './save';\n",
    'src/modules/domain/orders/save.ts': 'export const save = 1;\n',
    'src/modules/platform/cache/index.ts': "export { save } from '../../domain/orders/save';\n",
  } })), []);
});

test('an entry names what it hands out', (t) => {
  assert.deepEqual(said(judged(t, OWNER_RULES, { files: {
    'src/modules/domain/orders/index.ts': "export { save } from './save';\nexport * from './save';\n",
    'src/modules/domain/orders/save.ts': "export * from './inner';\nexport const save = 1;\n",
    'src/modules/domain/orders/inner.ts': 'export const inner = 1;\n',
  } })), ['ARCH_OWNER_EXPORT_STAR src/modules/domain/orders/index.ts:2']);
});
