// proves: BE_CONFIG_OWNER
// proves: BE_PERSISTENCE_NO_RAW_SQL
import test from 'node:test';
import { assertMoldCases } from '../../../../test/helpers/mold-cases.mjs';

// `no-raw-sql` holds its mold half only (which files and imports hold SQL text): the calls stay in eslint.
for (const rule of ['no-direct-env-read', 'no-raw-sql']) {
  test(`${rule}: every case of the canon rule`, () => assertMoldCases(rule));
}
