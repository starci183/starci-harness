import test from 'node:test';
import assert from 'node:assert/strict';
import { archFixture, runArch, findings } from '../../../../test/helpers/hfs-arch-fixture.mjs';

// `be-background-unowned` BE_BACKGROUND_UNOWNED: background roles (processor, consumer, scheduler, saga, event-handler)
// are composed ONLY by an app of kind `worker` (never `api`).

const unowned = (report: Parameters<typeof findings>[0]) => findings(report, 'BE_BACKGROUND_UNOWNED');

const PROCESSOR_FILES = {
  'src/features/jobs/send/transport/queue/send.processor.ts': 'export class SendProcessor { process() { return 1; } }\n',
  'src/features/jobs/send/transport/queue/send-queue.module.ts': "import { SendProcessor } from './send.processor';\nexport class SendQueueModule { static providers = [SendProcessor]; }\n",
  'src/features/jobs/send/index.ts': "export { SendQueueModule } from './transport/queue/send-queue.module';\n",
  'src/features/reactors/stock/transport/message/order-placed.consumer.ts': 'export class OrderPlacedConsumer { handle() { return 1; } }\n',
  'src/features/reactors/stock/transport/message/stock-message.module.ts': "import { OrderPlacedConsumer } from './order-placed.consumer';\nexport class StockMessageModule { static providers = [OrderPlacedConsumer]; }\n",
  'src/features/reactors/stock/index.ts': "export { StockMessageModule } from './transport/message/stock-message.module';\n",
};

test('BE_BACKGROUND_UNOWNED: a processor or consumer composed only by an api app is refused', t => {
  const root = archFixture(t, {
    declaration: {
      apps: [{ name: 'api', kind: 'api' }],
      patterns: ['event-bus', 'fenced-job', 'queue'],
    },
    files: {
      ...PROCESSOR_FILES,
      'apps/api/src/app.module.ts': "import { SendQueueModule } from '../../../src/features/jobs/send';\nimport { StockMessageModule } from '../../../src/features/reactors/stock';\nexport const imports = [SendQueueModule, StockMessageModule];\n",
    },
  });
  const hits = unowned(runArch(root));
  const paths = new Set(hits.map(item => item.path));
  assert.ok(paths.has('src/features/jobs/send/transport/queue/send.processor.ts'), JSON.stringify(hits));
  assert.ok(paths.has('src/features/reactors/stock/transport/message/order-placed.consumer.ts'), JSON.stringify(hits));
  assert.ok(hits.every(item => /kind worker \(never api\)/.test(item.message)), JSON.stringify(hits));
});

test('BE_BACKGROUND_UNOWNED: a processor and consumer composed by a worker app pass', t => {
  const root = archFixture(t, {
    declaration: {
      apps: [{ name: 'api', kind: 'api' }, { name: 'worker', kind: 'worker' }],
      patterns: ['event-bus', 'fenced-job', 'queue'],
    },
    files: {
      ...PROCESSOR_FILES,
      'apps/api/src/app.module.ts': 'export const imports = [];\n',
      'apps/worker/src/app.module.ts': "import { SendQueueModule } from '../../../src/features/jobs/send';\nimport { StockMessageModule } from '../../../src/features/reactors/stock';\nexport const imports = [SendQueueModule, StockMessageModule];\n",
    },
  });
  const hits = unowned(runArch(root));
  assert.deepEqual(hits, []);
});
