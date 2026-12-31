// be-core-owner.spec.mts - each demand of ownership: a file that keeps it and one that breaks it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { BE_CORE_OWNER_RULES } from './be-core-owner.mjs';

const DIR = 'src/modules/domain/orders';

test('a raw library is imported by its owner, however the import is written', (t) => {
  const found = judged(t, BE_CORE_OWNER_RULES, { files: {
    'src/modules/platform/database/right.ts': "import { DataSource } from 'typeorm';\n",
    [`${DIR}/right.ts`]: "import type { X } from './x';\nexport type Y = import('ioredis').Redis;\n",
    [`${DIR}/wrong.ts`]: "import Redis from 'ioredis';\nexport * from 'ioredis';\nexport const load = () => import('ioredis/built');\nconst old = require('ioredis');\nimport axios from 'axios';\n",
  } });
  assert.deepEqual(said(found), [1, 2, 3, 4, 5].map(line => `BE_INFRA_OWNER ${DIR}/wrong.ts:${line}`));
});

test('a service app does not reach into a sibling', (t) => {
  const found = judged(t, BE_CORE_OWNER_RULES, { apps: [{ name: 'core', kind: 'api' }, { name: 'mail', kind: 'api' }], files: {
    'apps/mail/src/app.module.ts': 'export class MailModule {}\n',
    'apps/core/src/main.ts': "import { AppModule } from './app.module';\nimport { MailModule } from '../../mail/src/app.module';\n",
  } });
  assert.deepEqual(said(found), ['BE_SERVICE_ISOLATION apps/core/src/main.ts:2']);
});
