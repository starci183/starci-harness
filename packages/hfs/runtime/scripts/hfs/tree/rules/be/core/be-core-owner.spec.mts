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

test('a driver another package wraps is told once, with the package to use; a workspace package too', (t) => {
  const found = judged(t, BE_CORE_OWNER_RULES, { files: {
    'src/modules/domain/orders/run.ts': "import { Queue } from 'bullmq';\nimport { exec } from 'node:child_process';\nimport { jwtVerify } from 'jose';\n",
  } });
  assert.deepEqual(said(found), [1, 2, 3].map(line => `BE_INFRA_OWNER src/modules/domain/orders/run.ts:${line}`));
  const messages = found.map(item => item.message).join('\n');
  assert.match(messages, /use @starci\/jobs through platform\/jobs/u);
  assert.match(messages, /use @starci\/execa through integrations\/process/u);
  assert.match(messages, /use @starci\/auth through integrations\/passport/u);
});
