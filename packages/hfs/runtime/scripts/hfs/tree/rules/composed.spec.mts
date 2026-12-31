import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../test/helpers/tree-fixture.mjs';
import { COMPOSED_RULES } from './composed.mjs';

const say = (name: string): string => `export class ${name} {}\n`;

test('every capability and feature is part of an app at run time, and every door of a feature by itself', (t) => {
  assert.deepEqual(said(judged(t, COMPOSED_RULES, { files: {
    'apps/core/src/app.module.ts': "import { Orders } from '../../../src/features/api/orders/application/orders.module';\nimport type { Loose } from '../../../src/modules/domain/loose';\nexport const AppModule = [Orders];\nexport type Held = Loose;\n",
    'src/features/api/orders/application/orders.module.ts': `import { clock } from '@modules/platform/clock';\n${say('Orders')}export const held = clock;\n`,
    'src/features/api/orders/transport/http/orders-http.module.ts': say('OrdersHttp'),
    'src/modules/platform/clock/index.ts': 'export const clock = 1;\n',
    'src/modules/domain/loose/index.ts': say('Loose'),
    'src/features/api/dead/index.ts': say('Dead'),
  } })), [
    'BE_FEATURE_NOT_COMPOSED src/features/api/dead/index.ts', 'BE_FEATURE_NOT_COMPOSED src/features/api/orders/transport/http/orders-http.module.ts',
    'BE_FEATURE_NOT_COMPOSED src/modules/domain/loose/index.ts',
  ]);
});

test('every page feature is mounted by a route of its app', (t) => {
  assert.deepEqual(said(judged(t, COMPOSED_RULES, { profile: 'fe', files: {
    'apps/web/src/app/page.tsx': "import { Home } from '../features/pages/home';\nimport type { Lost } from '../features/pages/lost';\nexport default Home;\nexport type Held = typeof Lost;\n",
    'apps/web/src/features/pages/home/index.tsx': 'export const Home = () => null;\n',
    'apps/web/src/features/pages/lost/index.tsx': 'export const Lost = () => null;\n',
  } })), ['FE_OWNER_REACHABLE apps/web/src/features/pages/lost/index.tsx']);
});
