// proves: BE_TRANSPORT_SHAPE
// proves: BE_CLI_CLIENT_BOUNDARY
// proves: BE_UPLOAD_BUFFERED
import test from 'node:test';
import { withKeptCompilerLibraries } from '../typescript-programs.mjs';
import { judgeRule } from '../../../../test/helpers/mold-door-cases.mjs';
import { CASES, FIRST_HALF, SUITE } from '../../../../test/helpers/mold-door-imports-suite.mjs';

// The compiler's library files are parsed once for the fixtures of a rule; each fixture's program goes when its batch is judged.
for (const rule of Object.keys(SUITE.codes).filter((name) => FIRST_HALF.includes(name))) {
  test(`${SUITE.codes[rule]}: every case of the ${rule} mold`, (t) => withKeptCompilerLibraries(() => judgeRule(t, SUITE, CASES, rule)));
}
