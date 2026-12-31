// be-core-env.spec.mts - who may import configuration and SQL text: a file that keeps it and one that breaks it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { BE_CORE_ENV_RULES } from './be-core-env.mjs';

const DIR = 'src/modules/domain/orders';

test('the process environment and a config library are not imported outside their places', (t) => {
  const found = judged(t, BE_CORE_ENV_RULES, { files: {
    'apps/core/src/main.ts': "import { env } from 'node:process';\n",
    'src/modules/platform/config/env-source.ts': "import { env } from 'process';\nexport class EnvSource {}\n",
    [`${DIR}/right.ts`]: "import { cwd } from 'node:process';\n",
    [`${DIR}/wrong.ts`]: "import { env } from 'node:process';\nimport 'dotenv/config';\nimport { ConfigService } from '@nestjs/config';\n",
  } });
  assert.deepEqual(said(found), [1, 2, 3].map(line => `BE_CONFIG_OWNER ${DIR}/wrong.ts:${line}`));
});

test('SQL text is named and filed in the test world and the database capability', (t) => {
  const found = judged(t, BE_CORE_ENV_RULES, { files: {
    'src/tests/world/a.sql.ts': "import { sql } from '@modules/platform/database';\n",
    'src/modules/platform/database/database.sql.ts': 'export const sql = 1;\n',
    [`${DIR}/right.ts`]: "import sql from './x';\n",
    [`${DIR}/wrong.sql.ts`]: "// a query\nimport { sql, SqlIdent as I } from '@modules/platform/database';\n",
  } });
  assert.deepEqual(said(found), [2, 2, 2].map(line => `BE_PERSISTENCE_NO_RAW_SQL ${DIR}/wrong.sql.ts:${line}`));
});
