// proves: BE_TEST_TOPOLOGY
import test from 'node:test';
import assert from 'node:assert/strict';
import { archFixture, runArch, type FileMap } from '../../../../test/helpers/hfs-arch-fixture.mjs';

const ORDER = 'src/modules/domain/order';
const PASSPORT = 'src/modules/integrations/passport';
const CLI = 'src/features/cli/migrate/subs';
const CHECKOUT = 'src/features/api/checkout';

/** Files that pass; a subject stands beside the specs that need it. */
const legal = [
  `${ORDER}/covered.service.ts`, `${ORDER}/covered.service.spec.ts`, `${ORDER}/covered.service.refunds.spec.ts`,
  `${CLI}/run.cli.ts`, `${CLI}/run.cli.spec.ts`,
  `${CHECKOUT}/application/start-checkout.handler.ts`, `${CHECKOUT}/transport/http/session.guard.ts`, `${CHECKOUT}/transport/graphql/order.mapper.ts`,
  `${ORDER}/kept/refund.policy.ts`, 'src/modules/integrations/beta-pay/beta-pay.client.ts',
  `${ORDER}/order.pause.policy.ts`, `${ORDER}/order.pause.policy.spec.ts`, `${ORDER}/http.client.ts`, `${ORDER}/http.client.spec.ts`,
  `${ORDER}/order.contracts.ts`, `${ORDER}/index.ts`,
  'src/tests/fixtures/orders.service.ts',
  'src/tests/e2e/checkout/order.e2e-spec.ts', 'src/tests/e2e/checkout/archive.spec.ts', 'src/tests/world/use-test-world.spec.ts',
  `${ORDER}/order.service.d.ts`,
  `${PASSPORT}/passport.kit.ts`, `${PASSPORT}/passport.kit.spec.ts`,
  'src/features/webhooks/payment/transport/http/payment.webhook.ts', 'src/features/webhooks/payment/transport/http/payment.webhook.spec.ts',
  'src/features/realtime/orders/transport/sse/orders.controller.ts', 'src/features/realtime/orders/transport/sse/orders.controller.spec.ts',
];

const missing = [`${ORDER}/order.service.ts`, 'src/modules/platform/cache/cache.service.ts', `${CLI}/seed.cli.ts`];
const orphan = [
  `${ORDER}/uncovered.service.refunds.spec.ts`, `${ORDER}/policies/refund.policy.spec.ts`, `${CLI}/gone.cli.spec.ts`, `${ORDER}/nothing-here.service.spec.ts`,
  'src/features/webhooks/ghost/transport/http/ghost.webhook.spec.ts', 'src/features/realtime/orders/transport/websocket/orders.gateway.spec.ts',
  'src/features/realtime/orders/transport/sse/ghost.controller.spec.ts',
];
const notService = [
  `${CHECKOUT}/application/start-checkout.handler.spec.ts`, `${CHECKOUT}/transport/graphql/order.resolver.spec.ts`, `${CHECKOUT}/transport/http/order.controller.spec.ts`,
  `${CHECKOUT}/transport/message/paid.consumer.spec.ts`, `${CHECKOUT}/transport/graphql/order.mapper.spec.ts`, `${CHECKOUT}/transport/http/session.guard.spec.ts`,
  `${ORDER}/order.module.spec.ts`, `${ORDER}/persistence/entities/order.entity.spec.ts`, `${ORDER}/order.options.spec.ts`, `${ORDER}/order-math.spec.ts`,
  `${ORDER}/order.spec.ts`, 'apps/core/src/api.composition.spec.ts', `${ORDER}/order.cli.spec.ts`,
  `${PASSPORT}/passport.config.spec.ts`, `${PASSPORT}/passport.options.spec.ts`, 'src/modules/integrations/mail/mail.kit.spec.ts',
  'src/features/plan/transport/http/pay.webhook.spec.ts', 'src/features/webhooks/payment/payment.controller.spec.ts',
];
const banned = [`${ORDER}/order.service.test.ts`, `${ORDER}/order.int-spec.ts`, 'src/tests/e2e/checkout/order.harness-spec.ts'];

const kindOf = (message: string) => /banned kind/.test(message) ? 'suffix' : /has no spec/.test(message) ? 'missing' : /nothing beside it/.test(message) ? 'orphan' : /unit spec of something/.test(message) ? 'notService' : null;

test('BE_TEST_TOPOLOGY: unit specs stand beside their subjects and there are only the sanctioned kinds of test file', (t) => {
  const files: FileMap = Object.fromEntries([...legal, ...missing, ...orphan, ...notService, ...banned].map((file) => [file, 'export {};\n']));
  const report = runArch(archFixture(t, { files, apps: [{ name: 'core', kind: 'api' }, { name: 'cli', kind: 'cli' }] }));
  const found = report.violations.filter((item) => item.ruleId === 'BE_TEST_TOPOLOGY' && kindOf(item.message));
  const expected = [
    ...missing.map((file) => `${file} missing`), ...orphan.map((file) => `${file} orphan`),
    ...notService.map((file) => `${file} notService`), ...banned.map((file) => `${file} suffix`),
  ];
  assert.deepEqual(found.map((item) => `${item.path} ${kindOf(item.message)}`).sort(), expected.sort());
});

test('BE_TEST_TOPOLOGY: a folder named dist or coverage inside a module is a folder like any other', (t) => {
  const files = ['src/modules/domain/coverage/coverage.service.ts', 'src/modules/platform/dist/dist.service.ts', 'src/modules/domain/coverage/gone.service.spec.ts'];
  const root = archFixture(t, { files: Object.fromEntries(files.map((file) => [file, 'export {};\n'])) });
  const found = runArch(root).violations.filter((item) => item.ruleId === 'BE_TEST_TOPOLOGY' && kindOf(item.message));
  assert.deepEqual(found.map((item) => `${item.path} ${kindOf(item.message)}`).sort(), [`${files[0]} missing`, `${files[2]} orphan`, `${files[1]} missing`].sort());
});

test('BE_TEST_TOPOLOGY: a moved or untracked file is judged where it lies', (t) => {
  const root = archFixture(t, { files: { [`${ORDER}/order.service.ts`]: 'export class OrderService {}\n', 'src/modules/domain/other/order.service.spec.ts': 'export {};\n' } });
  const found = runArch(root).violations.filter((item) => item.ruleId === 'BE_TEST_TOPOLOGY' && kindOf(item.message));
  assert.deepEqual(found.map((item) => `${item.path} ${kindOf(item.message)}`).sort(), [`${ORDER}/order.service.ts missing`, 'src/modules/domain/other/order.service.spec.ts orphan']);
});
