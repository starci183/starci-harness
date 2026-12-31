import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { FileMap } from '../../../../../test/helpers/hfs-arch-fixture.mjs';
import { judged, said } from '../../../../../test/helpers/tree-fixture.mjs';
import { COMPOSE_MODULE_RULES } from './be-compose-modules.mjs';

const ROOT = 'apps/core/src/app.module.ts';
const HEAD = "import { Module } from '@nestjs/common';\n";
const CLOCK = 'src/modules/platform/clock';
const ORDERS = 'src/modules/domain/orders';
const HTTP = 'src/features/api/orders/transport/http';
const APP = 'src/features/api/orders';

/** A module with its definition and options beside it, as the standard builds it. */
const built = (dir: string, name: string, type: string, metadata = '{}'): FileMap => ({
  [`${dir}/${name}.module.ts`]: `${HEAD}import { ConfigurableModuleClass } from './${name}.module-definition';\n@Module(${metadata}) export class ${type} extends ConfigurableModuleClass {}\n`,
  [`${dir}/${name}.module-definition.ts`]: 'export const ConfigurableModuleClass = class {};\n',
  [`${dir}/${name}.options.ts`]: 'export type Options = object;\n',
});
const root = (imports: string, head = "import { ClockModule } from '@modules/platform/clock/clock.module';\nimport { OrdersHttpModule } from '@features/api/orders/transport/http/orders-http.module';\n") => `${HEAD}${head}@Module({}) export class AppModule { static register() { return { module: AppModule, imports: [${imports}] }; } }\n`;
const SOUND: FileMap = {
  ...built(CLOCK, 'clock', 'ClockModule'),
  ...built(APP, 'orders', 'OrdersModule'),
  ...built(HTTP, 'orders-http', 'OrdersHttpModule'),
  [ROOT]: root('ClockModule.register({ isGlobal: true }), OrdersHttpModule.register({})'),
};
const judge = (t: TestContext, files: FileMap, keep: string) => said(judged(t, COMPOSE_MODULE_RULES, { files: { ...SOUND, ...files } })).filter(line => line.startsWith(keep));

test('modules built from definitions and listed once are silent', (t) => {
  assert.deepEqual(said(judged(t, COMPOSE_MODULE_RULES, { files: SOUND })), []);
});

test('a module without its definition, its base or a registration', (t) => {
  assert.deepEqual(judge(t, {
    [`${ORDERS}/orders.module.ts`]: `${HEAD}@Module({})\nexport class OrdersModule {}\n`,
    [`${ORDERS}/other.ts`]: `${HEAD}import { OrdersModule } from './orders.module';\n@Module({ imports: [OrdersModule] }) export class Other {}\n`,
  }, 'BE_MODULE_DEFINITION'), [
    `BE_MODULE_DEFINITION_MISSING ${ORDERS}/orders.module.ts:1`,
    `BE_MODULE_DEFINITION_MISSING ${ORDERS}/orders.module.ts:1`,
    `BE_MODULE_DEFINITION_MISSING ${ORDERS}/orders.module.ts:2`,
    `BE_MODULE_DEFINITION_MISSING ${ORDERS}/other.ts:3`,
  ].sort());
});

test('an app lists a capability once and app-wide; a sub-module has one importer; only a root says isGlobal', (t) => {
  assert.deepEqual(judge(t, {
    [ROOT]: root('ClockModule, ClockModule.register({ isGlobal: false }),\n  OrdersHttpModule.register({})'),
  }, 'BE_MODULE_SHAPE'), [`BE_MODULE_SHAPE ${ROOT}:4`, `BE_MODULE_SHAPE ${ROOT}:4`, `BE_MODULE_SHAPE ${ROOT}:4`]);
});

test('a second importer of a sub-module, a registered one imported again and a stray isGlobal', (t) => {
  const sub = (name: string, imports: string) => ({ [`${ORDERS}/${name}.module.ts`]: `${HEAD}import { PartModule } from './part.module';\nimport { ClockModule } from '@modules/platform/clock/clock.module';\n@Module({ imports: [${imports}] }) export class ${name}Module {}\n` });
  assert.deepEqual(judge(t, {
    [`${ORDERS}/part.module.ts`]: `${HEAD}@Module({}) export class PartModule {}\n`,
    ...sub('a', 'PartModule'),
    ...sub('b', 'PartModule,\n  ClockModule'),
    [`${ORDERS}/c.ts`]: 'export const options = { isGlobal: true };\n',
  }, 'BE_MODULE_SHAPE'), [`BE_MODULE_SHAPE ${ORDERS}/b.module.ts:4`, `BE_MODULE_SHAPE ${ORDERS}/b.module.ts:5`, `BE_MODULE_SHAPE ${ORDERS}/c.ts:1`]);
});

test('a feature has one module per transport, and its definitions and builders stay beside them', (t) => {
  assert.deepEqual(judge(t, {
    [`${HTTP}/place/place.module.ts`]: `${HEAD}@Module({}) export class PlaceModule {}\n`,
    [`${APP}/application/extra.module-definition.ts`]: 'export const x = 1;\n',
    [`${APP}/application/build.ts`]: "import { ConfigurableModuleBuilder } from '@nestjs/common';\nexport const built = new ConfigurableModuleBuilder().build();\n",
  }, 'BE_MODULE_SHAPE'), [
    `BE_MODULE_SHAPE ${APP}/application/build.ts:2`,
    `BE_MODULE_SHAPE ${APP}/application/extra.module-definition.ts:1`,
    `BE_MODULE_SHAPE ${HTTP}/place/place.module.ts:1`,
    `BE_MODULE_SHAPE ${HTTP}/place/place.module.ts:2`,
  ].sort());
});

test('an app lists transport modules of its kind, never an application module', (t) => {
  assert.deepEqual(judge(t, {
    ...built(`${APP}/transport/queue`, 'orders-queue', 'OrdersQueueModule'),
    [ROOT]: root('OrdersModule.register({}),\n  OrdersQueueModule.register({})', "import { OrdersModule } from '@features/api/orders/orders.module';\nimport { OrdersQueueModule } from '@features/api/orders/transport/queue/orders-queue.module';\n"),
  }, 'BE_MODULE_SHAPE'), [`BE_MODULE_SHAPE ${ROOT}:4`, `BE_MODULE_SHAPE ${ROOT}:5`]);
});

test('a name a statement of register binds is unknown', (t) => {
  assert.deepEqual(said(judged(t, COMPOSE_MODULE_RULES, { files: {
    ...SOUND,
    [ROOT]: root('ClockModule.register({ isGlobal: true })').replace('return {', 'const OrdersModule = load(); return {').replace('imports: [', 'imports: [OrdersModule, '),
  } })), []);
});
