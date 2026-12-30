// proves: BE_INFRA_OWNER
// proves: BE_SERVICE_ISOLATION
// proves: BE_UNNAMED_DATA_ACCESS
// proves: BE_SOURCE_FORM
import test from 'node:test';
import { assertMoldCases } from '../../../../test/helpers/mold-cases.mjs';

for (const rule of ['infra-import-owner', 'service-isolation', 'no-repository-class', 'no-test-double-in-source']) {
  test(`${rule}: every case of the canon rule`, () => assertMoldCases(rule));
}
