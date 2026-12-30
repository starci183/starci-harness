import test from 'node:test';
import assert from 'node:assert/strict';
import { archFixture, runArch, findings } from '../../../../test/helpers/hfs-arch-fixture.mjs';

// Custom Lego transport assembly for `kind: "server"` apps:
// - `be-module-shape` `module-per-transport` (BE_MODULE_SHAPE) checks that every transport module composed by an app
//   is allowed by its explicit `transports` list.
// - `be-background-unowned` `background-unowned` (BE_BACKGROUND_UNOWNED) checks that background roles (processor, consumer, etc.)
//   are owned by a `worker` app or a `server` app whose `transports` include the corresponding transport.

const moduleShape = (report: Parameters<typeof findings>[0]) => findings(report, 'BE_MODULE_SHAPE');
const unowned = (report: Parameters<typeof findings>[0]) => findings(report, 'BE_BACKGROUND_UNOWNED');

const TRANSPORT_FILES = {
  'src/features/api/orders/transport/http/orders.controller.ts': 'export class OrdersController { list() { return []; } }\n',
  'src/features/api/orders/transport/http/orders-http.module.ts': "import { Module } from '@nestjs/common';\nimport { OrdersController } from './orders.controller';\n@Module({ controllers: [OrdersController] })\nexport class OrdersHttpModule {}\n",
  'src/features/api/orders/transport/graphql/orders.resolver.ts': 'export class OrdersResolver { orders() { return []; } }\n',
  'src/features/api/orders/transport/graphql/orders-graphql.module.ts': "import { Module } from '@nestjs/common';\nimport { OrdersResolver } from './orders.resolver';\n@Module({ providers: [OrdersResolver] })\nexport class OrdersGraphqlModule {}\n",
  'src/features/api/orders/index.ts': "export { OrdersHttpModule } from './transport/http/orders-http.module';\nexport { OrdersGraphqlModule } from './transport/graphql/orders-graphql.module';\n",
  'src/features/jobs/send/transport/queue/send.processor.ts': 'export class SendProcessor { process() { return 1; } }\n',
  'src/features/jobs/send/transport/queue/send-queue.module.ts': "import { Module } from '@nestjs/common';\nimport { SendProcessor } from './send.processor';\n@Module({ providers: [SendProcessor] })\nexport class SendQueueModule {}\n",
  'src/features/jobs/send/index.ts': "export { SendQueueModule } from './transport/queue/send-queue.module';\n",
  'src/features/reactors/stock/transport/message/order-placed.consumer.ts': 'export class OrderPlacedConsumer { handle() { return 1; } }\n',
  'src/features/reactors/stock/transport/message/stock-message.module.ts': "import { Module } from '@nestjs/common';\nimport { OrderPlacedConsumer } from './order-placed.consumer';\n@Module({ providers: [OrderPlacedConsumer] })\nexport class StockMessageModule {}\n",
  'src/features/reactors/stock/index.ts': "export { StockMessageModule } from './transport/message/stock-message.module';\n",
};

const SERVER_APP_MODULE = [
  "import { Module } from '@nestjs/common';",
  "import { OrdersHttpModule, OrdersGraphqlModule } from '../../../src/features/api/orders';",
  "import { SendQueueModule } from '../../../src/features/jobs/send';",
  "import { StockMessageModule } from '../../../src/features/reactors/stock';",
  '@Module({ imports: [OrdersHttpModule, OrdersGraphqlModule, SendQueueModule, StockMessageModule] })',
  'export class AppModule {}',
  '',
].join('\n');

test('kind: "server" with explicit transports ["http", "graphql", "queue", "message"] passes `be-module-shape` and `be-background-unowned`', t => {
  const root = archFixture(t, {
    apps: [{ name: 'server', kind: 'server' }],
    declaration: {
      apps: [{ name: 'server', kind: 'server', transports: ['http', 'graphql', 'queue', 'message'] }],
      patterns: ['event-bus', 'fenced-job', 'queue'],
    },
    files: {
      ...TRANSPORT_FILES,
      'apps/server/src/app.module.ts': SERVER_APP_MODULE,
    },
  });
  const report = runArch(root);
  assert.deepEqual(moduleShape(report), [], JSON.stringify(moduleShape(report)));
  assert.deepEqual(unowned(report), [], JSON.stringify(unowned(report)));
});

test('kind: "server" without queue in transports refuses queue processors under `be-module-shape` and `be-background-unowned`', t => {
  const root = archFixture(t, {
    apps: [{ name: 'server', kind: 'server' }],
    declaration: {
      apps: [{ name: 'server', kind: 'server', transports: ['http', 'graphql'] }],
      patterns: ['event-bus', 'fenced-job', 'queue'],
    },
    files: {
      ...TRANSPORT_FILES,
      'apps/server/src/app.module.ts': SERVER_APP_MODULE,
    },
  });
  const report = runArch(root);
  const shapeHits = moduleShape(report);
  assert.ok(shapeHits.some(item => item.path === 'apps/server/src/app.module.ts' && /SendQueueModule|queue/.test(item.message)), JSON.stringify(shapeHits));
  const bgHits = unowned(report);
  assert.ok(bgHits.some(item => item.path === 'src/features/jobs/send/transport/queue/send.processor.ts'), JSON.stringify(bgHits));
});

test('kind: "server" with message but without queue in transports refuses SendQueueModule under `be-module-shape` while allowing StockMessageModule', t => {
  const root = archFixture(t, {
    apps: [{ name: 'server', kind: 'server' }],
    declaration: {
      apps: [{ name: 'server', kind: 'server', transports: ['http', 'graphql', 'message'] }],
      patterns: ['event-bus', 'fenced-job', 'queue'],
    },
    files: {
      ...TRANSPORT_FILES,
      'apps/server/src/app.module.ts': SERVER_APP_MODULE,
    },
  });
  const report = runArch(root);
  const shapeHits = moduleShape(report);
  assert.ok(shapeHits.some(item => item.path === 'apps/server/src/app.module.ts' && /SendQueueModule|queue/.test(item.message)), JSON.stringify(shapeHits));
  assert.equal(shapeHits.some(item => /StockMessageModule/.test(item.message)), false, JSON.stringify(shapeHits));
});
