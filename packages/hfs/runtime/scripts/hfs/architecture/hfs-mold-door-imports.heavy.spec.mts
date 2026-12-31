// proves: BE_TRANSPORT_SHAPE
// proves: BE_CLI_CLIENT_BOUNDARY
// proves: BE_UPLOAD_BUFFERED
import test from 'node:test';
import { withTypeScriptProgramRun } from '../typescript-programs.mjs';
import { judgeRule } from '../../../../test/helpers/mold-door-cases.mjs';
import { CASES, FIRST_HALF, SUITE } from '../../../../test/helpers/mold-door-imports-suite.mjs';

// One program run for the cases of a rule, as a check opens one around its work: the compiler's library files are parsed once for all its fixtures.
for (const rule of Object.keys(SUITE.codes).filter((name) => FIRST_HALF.includes(name))) {
  test(`${SUITE.codes[rule]}: every case of the ${rule} mold`, (t) => withTypeScriptProgramRun(() => judgeRule(t, SUITE, CASES, rule)));
}
