// proves: BE_PUBLIC_SURFACE
import test from 'node:test';
import { assertMoldCases } from '../../../../test/helpers/mold-cases.mjs';

for (const rule of ['import-owner-entry', 'no-self-module-alias', 'no-folder-reexport', 'no-relative-capability-escape']) {
  test(`${rule}: every case of the canon rule`, () => assertMoldCases(rule));
}
