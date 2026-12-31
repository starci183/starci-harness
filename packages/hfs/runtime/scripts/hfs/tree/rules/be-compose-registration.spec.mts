import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../test/helpers/tree-fixture.mjs';
import { COMPOSE_REGISTRATION_RULES } from './be-compose-registration.mjs';

const DECLARATION = { backend: undefined };
const DIR = 'src/features/api/orders';
const HEAD = "import { Module } from '@nestjs/common';\nimport { CommandHandler } from '@nestjs/cqrs';\n";
const SERVICE = 'src/modules/domain/orders/orders.service.ts';
const module = (name: string, providers: string, extra = '') => `${HEAD}import { OrdersService } from '@modules/domain/orders/orders.service';\nimport { PlaceHandler } from './place.handler';\n@Module({ providers: [${providers}]${extra} })\nexport class ${name} {}\n`;
const files = (owner: string, second: string) => ({
  [SERVICE]: 'export class OrdersService {}\n',
  [`${DIR}/place.handler.ts`]: `${HEAD}@CommandHandler(Object) export class PlaceHandler {}\n`,
  [`${DIR}/owner.module.ts`]: owner,
  [`${DIR}/second.module.ts`]: second,
  'apps/core/src/app.module.ts': `import '../../../src/features/api/orders/owner.module';\nimport '../../../src/features/api/orders/second.module';\nexport const AppModule = 1;\n`,
});
const judge = (t: Parameters<typeof judged>[0], map: ReturnType<typeof files>) => said(judged(t, COMPOSE_REGISTRATION_RULES, { files: map, declaration: DECLARATION }));

test('a handler registered once and a class provided by its owner alone are silent', (t) => {
  assert.deepEqual(judge(t, files(module('OwnerModule', 'PlaceHandler, OrdersService', ', exports: [OrdersService]'), module('SecondModule', ''))), []);
});

test('a second registration of an exported class and of a handler', (t) => {
  assert.deepEqual(judge(t, files(module('OwnerModule', 'PlaceHandler, OrdersService', ', exports: [OrdersService]'), module('SecondModule', 'PlaceHandler,\n  { provide: OrdersService, useClass: OrdersService }'))), [
    `BE_MODULE_HANDLER_REGISTRATION ${DIR}/place.handler.ts:3`,
    `BE_MODULE_PROVIDER_REREGISTRATION ${DIR}/second.module.ts:6`,
  ].sort());
});

test('a handler no module provides', (t) => {
  assert.deepEqual(judge(t, files(module('OwnerModule', ''), module('SecondModule', ''))), [`BE_MODULE_HANDLER_REGISTRATION ${DIR}/place.handler.ts:3`]);
});
