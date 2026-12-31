import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { appDeclaration, type FileMap } from '../../../../../test/helpers/hfs-arch-fixture.mjs';
import { judged, said } from '../../../../../test/helpers/tree-fixture.mjs';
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

test('one injector, its keys and one registration of each database are silent', (t) => {
  assert.deepEqual(judge(t, {
    'src/modules/domain/orders/orders.service.ts': "import { InjectEntityManagerOf } from '@modules/platform/database/database.decorators';\nexport class OrdersService { constructor(@InjectEntityManagerOf('core') private readonly manager: unknown) {} }\n",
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

test('a second door to a database, an undeclared name, a second injector and a database passed twice', (t) => {
  const SERVICE = 'src/modules/domain/orders/orders.service.ts';
  assert.deepEqual(judge(t, {
    [SERVICE]: `import { InjectDataSource, InjectEntityManager } from '@nestjs/typeorm';
import { InjectEntityManagerOf } from '@modules/platform/database/database.decorators';
export class OrdersService { constructor(@InjectEntityManager() a: unknown,
  @InjectDataSource() b: unknown,
  @InjectEntityManagerOf('other') c: unknown) {} }
export const InjectOrderEntityManager = 1;
`,
    [ROOT]: "import { DatabaseModule } from '@modules/platform/database/database.module';\nexport const AppModule = [DatabaseModule.register({ name: 'core' }),\n  DatabaseModule.register({ name: 'core' })];\n",
  }), [
    `BE_CONNECTION_DUPLICATE ${ROOT}:3`,
    `BE_CONNECTION_DUPLICATE ${SERVICE}:3`,
    `BE_CONNECTION_DUPLICATE ${SERVICE}:4`,
    `BE_CONNECTION_DUPLICATE ${SERVICE}:5`,
    `BE_CONNECTION_DUPLICATE ${SERVICE}:6`,
  ].sort());
});

test('two databases of a stack at one address', (t) => {
  assert.deepEqual(judge(t, {
    '../.starcistacks/dev/app/runtime/env/a.env': 'CORE_DB_URL=postgres://u:p@h/db\nAUDIT_DB_URL="postgres://v:q@h/db"\n',
  }), ['BE_CONNECTION_DUPLICATE ../.starcistacks/dev/app/runtime/env']);
});
