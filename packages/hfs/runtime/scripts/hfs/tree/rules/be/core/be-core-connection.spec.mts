// be-core-connection.spec.mts - one injector and one registration per database: a file that keeps it and one that breaks it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { BE_CORE_CONNECTION_RULES } from './be-core-connection.mjs';

const DB = 'src/modules/platform/database';
const DIR = 'src/modules/domain/orders';
const composition = {
  'src/modules/platform/composition/injector.ts': 'export type TypedParameterDecorator<T> = ParameterDecorator & { readonly of?: T };\nexport const injector = <T>(token: symbol): TypedParameterDecorator<T> => null as never;\n',
  'src/modules/platform/composition/index.ts': "export { injector, type TypedParameterDecorator } from './injector';\n",
};
const head = "import { injector, type TypedParameterDecorator } from '@modules/platform/composition';\nimport { EntityManager, DataSource } from 'typeorm';\n";

test('one injector of an EntityManager, under its own name', (t) => {
  const found = judged(t, BE_CORE_CONNECTION_RULES, { files: {
    ...composition,
    [`${DB}/database.decorators.ts`]: `${head}export const InjectEntityManagerOf = (name: string): TypedParameterDecorator<EntityManager> => injector<EntityManager>(Symbol(name));\n`,
    [`${DB}/index.ts`]: "export { InjectEntityManagerOf } from './database.decorators';\n",
    [`${DIR}/right.ts`]: `${head}export const InjectClock = (): TypedParameterDecorator<Date> => injector<Date>(Symbol());\n`,
    [`${DIR}/wrong.ts`]: `${head}export const InjectOrders = (): TypedParameterDecorator<EntityManager> => null as never;\nexport const InjectPlan = injector<EntityManager>(Symbol());\nexport function InjectMore(): TypedParameterDecorator<EntityManager> { return null as never; }\nexport { InjectEntityManagerOf as InjectCore } from '@modules/platform/database';\n`,
  } });
  assert.deepEqual(said(found), [3, 4, 5, 6].map(line => `BE_CONNECTION_DUPLICATE ${DIR}/wrong.ts:${line}`));
});

test('raw injectors and registrations stand in the platform database and the cli alone', (t) => {
  const text = `${head}import { InjectDataSource, TypeOrmModule, getEntityManagerToken } from '@nestjs/typeorm';\nimport { Module } from '@nestjs/common';\n`
    + '@Module({ imports: [TypeOrmModule.forRoot({})] })\nexport class A {\n  constructor(@InjectDataSource() readonly a: object) {}\n}\nexport const token = getEntityManagerToken();\nexport const source = new DataSource({});\n';
  const found = judged(t, BE_CORE_CONNECTION_RULES, { files: { [`${DB}/database.decorators.ts`]: text, [`${DIR}/wrong.ts`]: text } });
  assert.deepEqual(found.map(item => `${item.path ?? ''}:${String(item.line)}:${String(item.column)}`).sort(), ['5:21', '7:16', '9:22', '10:23'].map(at => `${DIR}/wrong.ts:${at}`).sort());
});
