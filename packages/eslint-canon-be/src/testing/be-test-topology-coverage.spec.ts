// proves: BE_TEST_TOPOLOGY
import test from 'node:test';
import { projectFixture } from '../../fixtures/project/tester.ts';
import { testsNoOverride } from './test-world.ts';

const goodWorld = 'src/tests/world/identity.client.ts';
const badWorld = 'src/tests/world/helpers.ts';
const service = 'src/modules/domain/order/covered.service.ts';
const spec = 'src/modules/domain/order/covered.service.spec.ts';
const e2e = 'src/tests/e2e/checkout/order.e2e-spec.ts';
const code = 'export {};';

test(`topology lint accepts valid witnesses and rejects violations`, t => {
  const fixture = projectFixture({ files: {
    [goodWorld]: code, [badWorld]: code, [service]: 'export class CoveredService {}', [spec]: code,
  } });
  t.after(fixture.cleanup);
  fixture.tester.run('tests-no-override', testsNoOverride, {
    valid: [{ filename: fixture.at(e2e), code }],
    invalid: [{ filename: fixture.at(e2e), code: 'export const p = { provide: 1, useValue: 2 };', errors: [{ messageId: 'override' }] }],
  });
});
