import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged } from '../../../../../test/helpers/tree-fixture.mjs';
import { DEAD_EXPORT_RULES } from './dead-exports.mjs';

const PLATFORM = 'src/modules/platform/operations';
const POLICY = { [`${PLATFORM}/index.ts`]: "export { defineOperations } from './operation.policy';\n", [`${PLATFORM}/operation.policy.ts`]: 'export const defineOperations = <T>(table: T): T => table;\n' };
const only = (code: string, findings: ReturnType<typeof judged>): string[] => findings.filter(item => item.ruleId === code).map(item => item.path ?? '').sort();
const dead = (findings: ReturnType<typeof judged>): string[] => findings.filter(item => item.ruleId === 'HFS_UNUSED_EXPORT').map(item => / exports (\S+),/u.exec(item.message)?.[1] ?? '').sort();

test('what an owner hands out is taken outside of it: by name, by a namespace, by a file it passes on, by the spec of a door', (t) => {
  assert.deepEqual(dead(judged(t, DEAD_EXPORT_RULES, { files: {
    'src/modules/domain/orders/index.ts': "export { taken, asked, passed, tested, inside, dead } from './save';\nexport const own = 1;\n",
    'src/modules/domain/orders/save.ts': 'export const taken = 1, asked = 2, passed = 3, tested = 4, inside = 5, dead = 6;\n',
    'src/modules/domain/orders/other.ts': "import { inside } from './index';\nexport const other = inside;\n",
    'src/features/api/pay/index.ts': "import { taken } from '@modules/domain/orders';\nimport * as orders from '@modules/domain/orders';\nexport const pay = taken + orders.asked;\n",
    'src/features/webhooks/bank/index.ts': "export { passed as given } from '@modules/domain/orders';\n",
    'src/features/webhooks/bank/bank.webhook.spec.ts': "import { tested } from '@modules/domain/orders';\nvoid tested;\n",
    'apps/core/src/app.module.ts': "import { given } from '../../../src/features/webhooks/bank';\nimport { pay } from '../../../src/features/api/pay';\nexport const AppModule = [given, pay];\n",
  } })), ['dead', 'inside', 'own']);
});

test('what a shipped capability hands out for a rule to send code to is no dead export', (t) => {
  const text = 'export const MaxJsonBytes = 1;\nexport const Dead = 2;\n';
  assert.deepEqual(dead(judged(t, DEAD_EXPORT_RULES, { files: { 'src/modules/platform/graphql/index.ts': text, 'src/modules/platform/cache/index.ts': text } })), ['Dead', 'Dead', 'MaxJsonBytes']);
});

test('a file is reached from a root of the app, and the emitter reads the operations of an HTTP app', (t) => {
  const table = (text: string) => judged(t, DEAD_EXPORT_RULES, { files: { ...POLICY,
    'apps/core/src/operations.ts': text, 'apps/core/src/extra.ts': 'export const extra = 1;\n',
  } });
  const define = `import { defineOperations as register } from '../../../${PLATFORM}';\n`;
  const reads = [`${define}export const OPERATIONS = register({ 'health.read@1': 1 });\n`, `${define}const entries = { 'health.read@1': 1 };\nconst table = register(entries);\nexport { table as OPERATIONS };\n`];
  for (const text of reads) assert.deepEqual(only('HFS_UNUSED_FILE', table(text)).filter(file => file.startsWith('apps/')), ['apps/core/src/extra.ts']);
  const ignored = [`${define}export const OPERATIONS = register({});\n`, "export const OPERATIONS = { 'health.read@1': 1 };\n", `${define}export const OTHER = register({ 'health.read@1': 1 });\n`];
  for (const text of ignored) assert.deepEqual(only('HFS_UNUSED_FILE', table(text)).filter(file => file.startsWith('apps/')), ['apps/core/src/extra.ts', 'apps/core/src/operations.ts']);
});
