import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../test/helpers/tree-fixture.mjs';
import { TIER_RULES } from './tiers.mjs';

const only = (code: string, findings: ReturnType<typeof judged>): string[] => said(findings).filter(item => item.startsWith(code));

test('a tier imports only the tiers below it, by a type and by a barrel too', (t) => {
  const findings = judged(t, TIER_RULES, { files: {
    'src/modules/platform/cache/index.ts': "import type { Order } from '@modules/domain/orders';\nexport type Held = Order;\n",
    'src/modules/domain/orders/index.ts': "export { type Order } from './order.types';\nimport { cache } from '@modules/platform/clock';\nexport const held = cache;\n",
    'src/modules/domain/orders/order.types.ts': 'export interface Order { readonly id: string }\n',
    'src/modules/platform/clock/index.ts': 'export const cache = 1;\n',
    'src/features/api/orders/index.ts': "export { held } from '@modules/domain/orders';\n",
  } });
  assert.deepEqual(only('BE_', findings), ['BE_TIER_DIRECTION src/modules/platform/cache/index.ts:1']);
  assert.match(findings.find(item => item.ruleId === 'BE_TIER_DIRECTION')?.message ?? '', /a platform may import only .*; it imports a domain \(type-only imports count\)\.$/u);
});

test('a feature imports no feature of its kind and none of another, and the second says the ways across', (t) => {
  const findings = judged(t, TIER_RULES, { declaration: { patterns: ['event-bus', 'fenced-job'] }, files: {
    'src/features/jobs/send/index.ts': 'export const send = 1;\n',
    'src/features/jobs/send/steps/mail.step.ts': "import { stock } from '../../../reactors/stock';\nexport const step = stock;\n",
    'src/features/reactors/stock/index.ts': 'export const stock = 1;\n',
    'src/features/api/orders/index.ts': "import { pay } from '../payments';\nimport { local } from './local';\nexport const order = pay + local;\n",
    'src/features/api/orders/local.ts': 'export const local = 1;\n',
    'src/features/api/payments/index.ts': 'export const pay = 1;\n',
  } });
  assert.deepEqual(only('BE_', findings), ['BE_FEATURE_IMPORTS_FEATURE src/features/api/orders/index.ts:1', 'BE_KIND_ISOLATION src/features/jobs/send/steps/mail.step.ts:1']);
  assert.match(findings.find(item => item.ruleId === 'BE_KIND_ISOLATION')?.message ?? '', /a jobs feature imports a reactors feature\. .*a job, a realtime publication or a declared event bus\.$/u);
});

test('an app of the front end imports no other app, and a component only the layers after it', (t) => {
  const findings = judged(t, TIER_RULES, { profile: 'fe', apps: [{ name: 'web', kind: 'next' }, { name: 'admin', kind: 'next' }], files: {
    'apps/web/src/features/pages/home/index.tsx': "import { Row } from '../../../../../admin/src/components/blocks/row';\nexport const Home = Row;\n",
    'apps/admin/src/components/blocks/row/index.tsx': 'export const Row = () => null;\n',
    'apps/web/src/components/blocks/card/index.tsx': "import { Home } from '../../../features/pages/home';\nexport const Card = Home;\n",
  } });
  assert.deepEqual(only('FE_', findings), ['FE_APP_ISOLATION apps/web/src/features/pages/home/index.tsx:1', 'FE_TIER_DIRECTION apps/web/src/components/blocks/card/index.tsx:1']);
});

test('owners stand in no ring, and one finding names the whole of it', (t) => {
  const findings = judged(t, TIER_RULES, { files: {
    'src/modules/domain/a/index.ts': "import type { B } from '../b';\nexport type A = B;\n",
    'src/modules/domain/b/index.ts': "import { c } from '../c';\nexport type B = typeof c;\n",
    'src/modules/domain/c/index.ts': "import type { A } from '../a';\nexport const c: A | null = null;\n",
    'src/modules/domain/d/index.ts': "import { c } from '../c';\nexport const d = c;\n",
  } });
  assert.deepEqual(only('ARCH_', findings), ['ARCH_OWNER_CYCLE src/modules/domain/a/index.ts:1']);
  assert.match(findings.find(item => item.ruleId === 'ARCH_OWNER_CYCLE')?.message ?? '', /^Owner cycle: src\/modules\/domain\/a -> src\/modules\/domain\/b -> src\/modules\/domain\/c -> src\/modules\/domain\/a; type-only/u);
});
