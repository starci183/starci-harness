import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { appDeclaration, type AppEntry, type FileMap } from '../../../../../../../test/helpers/side-fixture.mjs';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { COMPOSE_CONTEXT_RULES } from './be-compose-contexts.mjs';

const APPS: AppEntry[] = [{ name: 'core', kind: 'api' }, { name: 'ship', kind: 'api' }];
const DATABASES = { core: { schema: 'public', apps: ['core'] }, billing: { schema: 'billing', apps: ['ship'] } };
const manifest = (): string => JSON.stringify({ ...appDeclaration('be', { apps: APPS }), databases: DATABASES });
const judge = (t: TestContext, files: FileMap) => judged(t, COMPOSE_CONTEXT_RULES, { apps: APPS, files: { '../hfs.json': manifest(), ...files } });

const ORDERS = 'src/modules/domain/orders';
const INVOICES = 'src/modules/domain/invoices';
const LIST = 'src/modules/platform/database/entities.ts';
const ROOT = 'apps/core/src/app.module.ts';
const entity = (name: string, extra = '') => `import { Entity, ManyToOne } from 'typeorm';\n${extra}@Entity('${name.toLowerCase()}') export class ${name} {}\n`;
const capability = (cap: string, list: string, name: string): FileMap => ({
  [`${cap}/index.ts`]: `export { ${list} } from './persistence/entities';\n`,
  [`${cap}/persistence/entities/${name.toLowerCase()}.entity.ts`]: entity(name),
  [`${cap}/persistence/entities/index.ts`]: `import { ${name} } from './${name.toLowerCase()}.entity';\nexport const ${list} = [${name}];\n`,
});
const DATABASE_MODULE = 'export class DatabaseModule { static register(options: object) { return options; } }\n';
const register = (databases: readonly string[], lists: readonly string[]) => `import { DatabaseModule } from '@modules/platform/database/database.module';
import { CORE_ENTITIES, BILLING_ENTITIES } from '@modules/platform/database/entities';
export const AppModule = [DatabaseModule.register({ connections: [${databases.map((name, index) => `{ name: '${name}', entities: ${lists[index] ?? ''} }`).join(', ')}] })];
`;
const SOUND: FileMap = {
  ...capability(ORDERS, 'ordersEntities', 'Order'),
  ...capability(INVOICES, 'invoicesEntities', 'Invoice'),
  [LIST]: "import { ordersEntities } from '@modules/domain/orders';\nimport { invoicesEntities } from '@modules/domain/invoices';\nexport const CORE_ENTITIES = [...ordersEntities];\nexport const BILLING_ENTITIES = [...invoicesEntities];\n",
  'src/modules/platform/database/database.module.ts': DATABASE_MODULE,
  [ROOT]: register(['core'], ['CORE_ENTITIES']),
  'apps/ship/src/app.module.ts': register(['billing'], ['BILLING_ENTITIES']),
};

test('capabilities that keep their entities, lists and databases are silent', (t) => {
  assert.deepEqual(said(judge(t, SOUND)), []);
});

test('the schema of a capability: folders, placement, migrations, lists and exports', (t) => {
  assert.deepEqual(said(judge(t, {
    ...SOUND,
    'src/modules/domain/orders/migrations/1.sql': 'select 1;\n',
    'src/modules/domain/orders/entities/x.ts': 'export const x = 1;\n',
    [`${ORDERS}/stray.entity.ts`]: entity('Stray'),
    [`${ORDERS}/old.ts`]: "import type { MigrationInterface } from 'typeorm';\nexport class Old implements MigrationInterface {}\n",
    [LIST]: "import { ordersEntities } from '@modules/domain/orders';\nexport const CORE_ENTITIES = [...ordersEntities];\nexport const BILLING_ENTITIES = [];\n",
    [`${INVOICES}/index.ts`]: "export { Invoice } from './persistence/entities/invoice.entity';\n",
  })), [
    `BE_SCHEMA_OWNER ${INVOICES}/index.ts:1`,
    `BE_SCHEMA_OWNER ${INVOICES}/index.ts:1`,
    `BE_SCHEMA_OWNER src/modules/domain/orders/entities/x.ts:1`,
    `BE_SCHEMA_OWNER src/modules/domain/orders/migrations/1.sql:1`,
    `BE_SCHEMA_OWNER ${ORDERS}/old.ts:2`,
    `BE_SCHEMA_OWNER ${ORDERS}/stray.entity.ts:2`,
    `BE_SCHEMA_OWNER ${LIST}:1`,
  ].sort());
});

test('a capability registered on two databases, and on one hfs.json does not declare', (t) => {
  assert.deepEqual(said(judge(t, { ...SOUND, 'apps/ship/src/app.module.ts': register(['billing', 'other'], ['BILLING_ENTITIES', 'CORE_ENTITIES']) }))
    .filter(line => line.startsWith('BE_SCHEMA')), ['BE_SCHEMA_OWNER apps/ship/src/app.module.ts:3', 'BE_SCHEMA_OWNER apps/ship/src/app.module.ts:3']);
});

test('an app composes and imports its own contexts only; an auth guard of identity may be imported', (t) => {
  assert.deepEqual(said(judge(t, {
    ...SOUND,
    [`${INVOICES}/invoice.service.ts`]: 'export class InvoiceService {}\n',
    'src/modules/domain/identity/index.ts': "export class AuthGuard {}\n",
    'src/modules/domain/identity/persistence/entities/index.ts': 'export const identityEntities = [];\n',
    [ROOT]: `${register(['core', 'billing'], ['CORE_ENTITIES', 'BILLING_ENTITIES'])}import '../../../src/modules/domain/invoices/invoice.service';\n`,
  })).filter(line => line.startsWith('BE_CONTEXT_OWNER')), [`BE_CONTEXT_OWNER ${ROOT}:3`, `BE_CONTEXT_OWNER ${ROOT}:4`]);
});

test('a relation or an import never crosses a context', (t) => {
  assert.deepEqual(said(judge(t, {
    ...SOUND,
    [`${ORDERS}/persistence/entities/order.entity.ts`]: entity('Order', "import { Invoice } from '../../../invoices/persistence/entities/invoice.entity';\n") .replace('class Order {}', 'class Order {\n  @ManyToOne(() => Invoice) invoice!: unknown;\n}'),
    [`${ORDERS}/order.service.ts`]: "import type { Invoice } from '../invoices/persistence/entities/invoice.entity';\nexport class OrderService {}\n",
  })).filter(line => line.startsWith('BE_CONTEXT_COUPLING')), [`BE_CONTEXT_COUPLING ${ORDERS}/order.service.ts:1`, `BE_CONTEXT_COUPLING ${ORDERS}/persistence/entities/order.entity.ts:4`]);
});

test('a runner app composes every database that holds tables', (t) => {
  const apps: AppEntry[] = [...APPS, { name: 'db', kind: 'cli' }];
  const options = (root: string) => ({ apps, files: { '../hfs.json': JSON.stringify({ ...appDeclaration('be', { apps }), databases: DATABASES }), ...SOUND, 'apps/db/src/app.module.ts': root, 'apps/db/src/main.ts': 'void 0;\n' } });
  assert.deepEqual(said(judged(t, COMPOSE_CONTEXT_RULES, options(register(['core', 'billing'], ['CORE_ENTITIES', 'BILLING_ENTITIES'])))), []);
  assert.deepEqual(said(judged(t, COMPOSE_CONTEXT_RULES, options(register(['core'], ['CORE_ENTITIES'])))), ['BE_CONTEXT_OWNER apps/db/src/app.module.ts:1']);
});

test('a table of the engine is mapped by the capability that owns it alone', (t) => {
  const engineOwned = { capability: 'orders', tables: ['order'], partitionsOf: 'order', views: 'v_*', manifest: 'engine.json' };
  const options = (files: FileMap) => ({ apps: APPS, files: { '../hfs.json': JSON.stringify({ ...appDeclaration('be', { apps: APPS, engineOwned }), databases: DATABASES }), ...SOUND, ...files } });
  assert.deepEqual(said(judged(t, COMPOSE_CONTEXT_RULES, options({}))), []);
  assert.deepEqual(said(judged(t, COMPOSE_CONTEXT_RULES, options({ [`${INVOICES}/persistence/entities/copy.entity.ts`]: "import { Entity } from 'typeorm';\n@Entity({ name: 'v_open' }) export class Copy {}\n" }))),
    [`BE_SCHEMA_OWNER ${INVOICES}/persistence/entities/copy.entity.ts:1`]);
});
