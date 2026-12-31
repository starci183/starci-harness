// be-core-layering.spec.mts - each demand on the public surface of an owner: a file that keeps it and one that breaks it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { BE_CORE_LAYERING_RULES } from './be-core-layering.mjs';

const PLAN = 'src/modules/domain/plan';
const ORDERS = 'src/modules/domain/orders';

test('another owner is reached by its entry, and an owner reaches itself relatively', (t) => {
  const found = judged(t, BE_CORE_LAYERING_RULES, { files: {
    [`${PLAN}/plan.service.ts`]: 'export const a = 1;\n',
    [`${PLAN}/index.ts`]: "export { a } from './plan.service';\n",
    [`${ORDERS}/right.service.ts`]: "import { a } from '@modules/domain/plan';\nimport { b } from './wrong.service';\n",
    [`${ORDERS}/wrong.service.ts`]: [
      "import { a } from './index';",
      "import { b } from '@modules/domain/plan/plan.service';",
      "import { c } from '@modules/domain';",
      "import { d } from '@modules/domain/orders';",
      "import { e } from '../plan/plan.service';",
      "export * from '.';",
      '',
    ].join('\n'),
  } });
  // Lines 2 and 5 go past the entry of another owner: owners.mts says that of production source.
  assert.deepEqual(said(found), [1, 3, 4, 6].map(line => `BE_PUBLIC_SURFACE ${ORDERS}/wrong.service.ts:${line}`));
});

test('a spec that goes past the entry of another owner is told once, by the code of that fact', (t) => {
  const found = judged(t, BE_CORE_LAYERING_RULES, { files: {
    [`${PLAN}/plan.service.ts`]: 'export const a = 1;\n',
    [`${PLAN}/index.ts`]: "export { a } from './plan.service';\n",
    [`${ORDERS}/a.spec.ts`]: "import { a } from '@modules/domain/plan/plan.service';\nimport { b } from '../plan/plan.service';\nimport { c } from '../plan';\nimport { d } from '@modules/domain/plan';\n",
  } });
  assert.deepEqual(said(found), [`ARCH_OWNER_EXPORT_BYPASS ${ORDERS}/a.spec.ts:1`, `ARCH_OWNER_EXPORT_BYPASS ${ORDERS}/a.spec.ts:2`, `BE_PUBLIC_SURFACE ${ORDERS}/a.spec.ts:3`]);
});

test('an index holds named re-exports alone, at the root of its owner', (t) => {
  const found = judged(t, BE_CORE_LAYERING_RULES, { files: {
    [`${PLAN}/index.ts`]: "export { a } from './a';\nexport type { B } from './b';\n",
    [`${PLAN}/persistence/entities/index.ts`]: 'export const PlanEntities = [];\n',
    [`${ORDERS}/index.ts`]: "export * from './a';\nexport * as b from './b';\nimport { c } from './c';\nexport const d = c;\nexport { d as e };\nexport default 1;\n",
    [`${ORDERS}/nested/index.ts`]: "export { a } from '../a';\n",
  } });
  assert.deepEqual(said(found), [
    ...[1, 2, 3, 4, 5, 6].map(line => `BE_PUBLIC_SURFACE ${ORDERS}/index.ts:${line}`),
    `BE_PUBLIC_SURFACE ${ORDERS}/nested/index.ts:1`,
  ].sort());
});
