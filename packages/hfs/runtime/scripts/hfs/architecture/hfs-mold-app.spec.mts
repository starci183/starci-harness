// proves: BE_APP_OPTIONS_COMPOSITION
// proves: BE_COMPOSITION_UNTYPED
// proves: BE_APP_MODULE_LIST_INLINE
// proves: BE_APP_ENV_REQUIRED
// proves: BE_ENTITY_IN_CONTRACT
// proves: BE_SCHEMA_AUTHORITY
// proves: BE_RAW_INJECT
import test from 'node:test';
import { assertMoldCases } from '../../../../test/helpers/mold-cases.mjs';

// The last four hold their mold half only: what `main.ts` calls, which types a boundary reaches, how a connection is used and the
// JSDoc of an injector stay in eslint.
for (const rule of ['app-options-composition-free', 'app-composition-typed', 'app-module-list-inline', 'app-env-required', 'no-entity-in-contract', 'no-runtime-schema', 'injector-shape']) {
  test(`${rule}: every case of the canon rule`, () => assertMoldCases(rule));
}
