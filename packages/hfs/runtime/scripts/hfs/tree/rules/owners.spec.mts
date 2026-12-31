import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../test/helpers/tree-fixture.mjs';
import { OWNER_RULES } from './owners.mjs';

test('another owner is entered through its entry, a barrel on the way included', (t) => {
  assert.deepEqual(said(judged(t, OWNER_RULES, { files: {
    'src/modules/domain/orders/index.ts': "export { save } from './save';\n",
    'src/modules/domain/orders/save.ts': "import { inner } from './inner';\nexport const save = inner;\n",
    'src/modules/domain/orders/inner.ts': 'export const inner = 1;\n',
    'src/features/api/good/index.ts': "export { save } from '@modules/domain/orders';\n",
    'src/features/api/bad/index.ts': "export { held } from './held';\n",
    'src/features/api/bad/held.ts': "export { inner as held } from '../../../modules/domain/orders/inner';\n",
  } })), ['ARCH_OWNER_EXPORT_BYPASS src/features/api/bad/held.ts:1', 'ARCH_OWNER_EXPORT_BYPASS src/features/api/bad/index.ts:1']);
});

test('an entry names what it hands out', (t) => {
  assert.deepEqual(said(judged(t, OWNER_RULES, { files: {
    'src/modules/domain/orders/index.ts': "export { save } from './save';\nexport * from './save';\n",
    'src/modules/domain/orders/save.ts': "export * from './inner';\nexport const save = 1;\n",
    'src/modules/domain/orders/inner.ts': 'export const inner = 1;\n',
  } })), ['ARCH_OWNER_EXPORT_STAR src/modules/domain/orders/index.ts:2']);
});
