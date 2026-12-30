// proves: BE_UNNAMED_DATA_ACCESS
// proves: BE_CONNECTION_DUPLICATE
// proves: BE_TRANSPORT_SHAPE
// proves: BE_ENTITY_EXTENDS_BASE
import test from 'node:test';
import { assertMoldCases } from '../../../../test/helpers/mold-cases.mjs';

// `named-entity-manager-only` holds its mold half only: `.getRepository` and an awaited connection are calls and stay in eslint.
for (const rule of ['must-inject-entity-manager', 'named-entity-manager-only', 'no-injected-repository', 'require-entity-table-name', 'entity-extends-base', 'one-connection-per-database', 'em-injection-slots']) {
  test(`${rule}: every case of the canon rule`, () => assertMoldCases(rule));
}
