// be-core-schema.spec.mts - what an entity file and a DDL renderer may reach: a file that keeps it and one that breaks it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { BE_CORE_SCHEMA_RULES } from './be-core-schema.mjs';

const DIR = 'src/modules/domain/orders';
const declaration = { ddlRenderers: [{ path: 'packages/sdk/src/entity/render*.ts', reason: 'renders the DDL text the cli writes as migration files' }] };

test('an entity file imports nothing of a transport', (t) => {
  assert.deepEqual(said(judged(t, BE_CORE_SCHEMA_RULES, { files: {
    [`${DIR}/right.entity.ts`]: "import { Entity } from 'typeorm';\n",
    [`${DIR}/right.dto.ts`]: "import { Field } from '@nestjs/graphql';\n",
    [`${DIR}/wrong.entity.ts`]: "import { Field } from '@nestjs/graphql';\nimport { IsString } from 'class-validator';\n",
  } })), [1, 2].map(line => `BE_ENTITY_IN_CONTRACT ${DIR}/wrong.entity.ts:${line}`));
});

test('a renderer holds no database client, and only the cli reaches what it declares', (t) => {
  const sdk = '../../../../../packages/sdk/src';
  const found = judged(t, BE_CORE_SCHEMA_RULES, { declaration, files: {
    '../package.json': JSON.stringify({ name: 'fixture', private: true, workspaces: ['packages/*'] }),
    '../packages/sdk/package.json': JSON.stringify({ name: '@fixture/sdk', exports: { '.': './src/index.ts' } }),
    '../packages/sdk/src/index.ts': "export * from './entity/render';\nexport const other = 1;\n",
    '../packages/sdk/src/entity/render.ts': "import type { DataSource } from 'typeorm';\nexport const render = () => 'ddl';\n",
    'src/features/cli/entities/plan.cli.ts': `import { render } from '${sdk}';\n`,
    [`${DIR}/right.ts`]: `import { other } from '${sdk}';\nimport type { render } from '${sdk}';\n`,
    [`${DIR}/wrong.ts`]: `import { render } from '${sdk}';\nimport * as all from '@fixture/sdk';\nexport * from '${sdk}';\n`,
  } });
  assert.deepEqual(said(found), [
    'BE_SCHEMA_AUTHORITY ../packages/sdk/src/entity/render.ts:1', ...[1, 2, 3].map(line => `BE_SCHEMA_AUTHORITY ${DIR}/wrong.ts:${line}`),
  ]);
});
