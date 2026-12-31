import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { appDeclaration, type FileMap } from '../../../../../../../test/helpers/side-fixture.mjs';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { COMPOSE_CONNECTION_RULES } from './be-compose-connections.mjs';

const DIR = 'src/modules/platform/database';
const ROOT = 'apps/core/src/app.module.ts';
const manifest = (): string => JSON.stringify({ ...appDeclaration('be', { apps: [{ name: 'core', kind: 'api' }] }), databases: { core: { schema: 'public', apps: ['core'] }, audit: { schema: 'audit', apps: ['core'] } } });
const SOUND: FileMap = {
  [`${DIR}/database.decorators.ts`]: "import { getEntityManagerToken } from '@nestjs/typeorm';\nexport const entityManagerToken = (name: string) => getEntityManagerToken(name);\nexport const InjectEntityManagerOf = (name: string) => entityManagerToken(name);\n",
  [`${DIR}/database.config.ts`]: "export const KEYS = ['CORE_DB_URL', 'AUDIT_DB_URL'];\n",
  [`${DIR}/database.module.ts`]: 'export class DatabaseModule { static register(options: object) { return options; } }\n',
  [ROOT]: "import { DatabaseModule } from '@modules/platform/database/database.module';\nexport const AppModule = DatabaseModule.register({ connections: [{ name: 'core' }, { name: 'audit' }] });\n",
};
const judge = (t: TestContext, files: FileMap) => said(judged(t, COMPOSE_CONNECTION_RULES, { files: { '../hfs.json': manifest(), ...SOUND, ...files } }));

test('one injector and its keys are silent, and so is a name that cannot be followed', (t) => {
  assert.deepEqual(judge(t, {
    'src/modules/domain/orders/orders.service.ts': "import { InjectEntityManagerOf } from '@modules/platform/database/database.decorators';\nexport class OrdersService { constructor(@InjectEntityManagerOf('core') private readonly manager: unknown, @InjectEntityManagerOf(process.env.DATABASE) other: unknown) {} }\n",
  }), []);
});

test('the injector file, the config keys and the per-database files', (t) => {
  assert.deepEqual(judge(t, {
    [`${DIR}/database.decorators.ts`]: 'export const InjectEntityManagerOf = 1;\n',
    [`${DIR}/database.config.ts`]: "export const KEYS = ['OTHER_DB_URL', process.env.PG_DB_URL];\nexport const read = () => 'SOME_KEY';\n",
    [`${DIR}/audit.config.ts`]: 'export const x = 1;\n',
  }), [
    `BE_CONNECTION_DUPLICATE ${DIR}/audit.config.ts`,
    `BE_CONNECTION_DUPLICATE ${DIR}/database.config.ts:1`,
    `BE_CONNECTION_DUPLICATE ${DIR}/database.config.ts:1`,
    `BE_CONNECTION_DUPLICATE ${DIR}/database.decorators.ts`,
  ].sort());
});

test('a second door to a database, an undeclared name and a second injector', (t) => {
  const SERVICE = 'src/modules/domain/orders/orders.service.ts';
  assert.deepEqual(judge(t, {
    [SERVICE]: `import { InjectDataSource, InjectEntityManager } from '@nestjs/typeorm';
import { InjectEntityManagerOf } from '@modules/platform/database/database.decorators';
export class OrdersService { constructor(@InjectEntityManager() a: unknown,
  @InjectDataSource() b: unknown,
  @InjectEntityManagerOf('other') c: unknown) {} }
export const InjectOrderEntityManager = 1;
`,
  }), [
    // lines 3 and 4 are raw decorators, BE_RAW_INJECT's line
    `BE_CONNECTION_DUPLICATE ${SERVICE}:5`,
  ]);
});

test('two databases of a stack at one address', (t) => {
  assert.deepEqual(judge(t, {
    '../.starcistacks/dev/app/runtime/env/a.env': 'CORE_DB_URL=postgres://u:p@h/db\nAUDIT_DB_URL="postgres://v:q@h/db"\n',
  }), ['BE_CONNECTION_DUPLICATE ../.starcistacks/dev/app/runtime/env']);
});

const INJECTED = "import { injector, type TypedParameterDecorator } from '@modules/platform/composition';\nimport { EntityManager, DataSource } from 'typeorm';\n";
const COMPOSITION: FileMap = {
  'src/modules/platform/composition/injector.ts': 'export type TypedParameterDecorator<T> = ParameterDecorator & { readonly of?: T };\nexport const injector = <T>(token: symbol): TypedParameterDecorator<T> => null as never;\n',
  'src/modules/platform/composition/index.ts': "export { injector, type TypedParameterDecorator } from './injector';\n",
};

test('one injector of an EntityManager, under its own name', (t) => {
  const wrong = 'src/modules/domain/orders/wrong.ts';
  assert.deepEqual(judge(t, { ...COMPOSITION,
    [wrong]: `${INJECTED}export const InjectOrders = (): TypedParameterDecorator<EntityManager> => null as never;\nexport const InjectPlan = injector<EntityManager>(Symbol());\nexport function InjectMore(): TypedParameterDecorator<EntityManager> { return null as never; }\n`,
    'src/modules/domain/orders/right.ts': `${INJECTED}export const InjectClock = (): TypedParameterDecorator<Date> => injector<Date>(Symbol());\n`,
  }), [3, 4, 5].map(line => `BE_CONNECTION_DUPLICATE ${wrong}:${line}`));
});

test('a registration or a DataSource of its own stands in the platform database and the cli alone', (t) => {
  const wrong = 'src/modules/domain/orders/wrong.ts';
  const found = judge(t, {
    [wrong]: `${INJECTED}import { TypeOrmModule } from '@nestjs/typeorm';\nexport const imports = [TypeOrmModule.forRoot({})];\nexport const source = new DataSource({});\n`,
  });
  assert.deepEqual(found, [4, 5].map(line => `BE_CONNECTION_DUPLICATE ${wrong}:${line}`));
});
