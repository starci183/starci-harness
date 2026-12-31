// be-core-owner.spec.mts - each demand of ownership: a file that keeps it and one that breaks it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../test/helpers/tree-fixture.mjs';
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

test('persistence is held by no class and no free function of its own', (t) => {
  const orm = "import { EntityManager, Repository } from 'typeorm';\n";
  const text = `${orm}export class Store {\n  find(em: EntityManager) {}\n}\nexport function save(em: EntityManager) {}\nexport const load = (em: EntityManager) => em;\nconst own = (em: EntityManager) => em;\nexport class Other { repository(): Repository<object> { return null as never; } }\n`;
  const found = judged(t, BE_CORE_OWNER_RULES, { files: { [`${DIR}/orders.service.ts`]: `${orm}export class Right { constructor(readonly em: EntityManager) {} }\n`, [`${DIR}/wrong.ts`]: text } });
  assert.deepEqual(said(found), [2, 5, 6, 8].map(line => `BE_UNNAMED_DATA_ACCESS ${DIR}/wrong.ts:${line}`));
});

test('no name of production source carries the word of a test double', (t) => {
  const found = judged(t, BE_CORE_OWNER_RULES, { files: {
    [`${DIR}/right.ts`]: 'export class TemplateAdapter {}\nconst mock = 1;\nexport const { fake } = { fake: 1 };\nexport const stubborn = 1;\n',
    [`${DIR}/a.spec.ts`]: 'export class FakeClock {}\n',
    [`${DIR}/wrong.ts`]: 'export class FakeClock {}\nfunction mockOrders() {}\nexport const stub_mail = 1;\n',
  } });
  assert.deepEqual(said(found), [1, 2, 3].map(line => `BE_SOURCE_FORM ${DIR}/wrong.ts:${line}`));
});
