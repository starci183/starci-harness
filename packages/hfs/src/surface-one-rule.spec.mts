import assert from 'node:assert/strict';
import test from 'node:test';

import { LINT_ENFORCERS, belongsTo } from '../runtime/scripts/hfs/architecture/surface.mjs';

const owners = (finding: Parameters<typeof belongsTo>[1]) => LINT_ENFORCERS.filter((rule) => belongsTo(rule, finding)).map((rule) => rule.id);

test('a finding of a row that names its check or its mold reaches that rule alone', () => {
  for (const rule of LINT_ENFORCERS) {
    if (rule.via === undefined && rule.mold === undefined) continue;
    for (const code of rule.codes) {
      const finding = rule.mold === undefined ? { ruleId: code, check: rule.via } : { ruleId: code, check: 'doorImports', mold: rule.mold };
      assert.deepEqual(owners(finding), [rule.id], `${code} of ${rule.id}`);
    }
  }
});

test('a finding no row claims by check or mold stays with the row of its code', () => {
  assert.deepEqual(owners({ ruleId: 'BE_CONNECTION_DUPLICATE', check: 'connectionMap' }), ['connection-map']);
  assert.deepEqual(owners({ ruleId: 'BE_DEFAULT_DENY', check: 'defaultDeny' }), ['default-deny-app-guard']);
  assert.deepEqual(owners({ ruleId: 'BE_ERROR_HOME', check: 'errorCodes' }), ['error-code-unique']);
});
