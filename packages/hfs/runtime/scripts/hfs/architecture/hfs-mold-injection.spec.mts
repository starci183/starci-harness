// proves: BE_RAW_INJECT
// proves: BE_INFRA_OWNER
import test from 'node:test';
import { assertMoldCases } from '../../../../test/helpers/mold-cases.mjs';

for (const rule of ['injector-only', 'infra-needs-injector', 'no-module-ref', 'no-forward-ref', 'http-client-only-in-integrations']) {
  test(`${rule}: every case of the canon rule`, () => assertMoldCases(rule));
}
