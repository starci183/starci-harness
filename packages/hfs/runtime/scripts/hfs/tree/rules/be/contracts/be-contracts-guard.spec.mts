import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { CONTRACT_GUARD_RULES } from './be-contracts-guard.mjs';

const payload = (provider: string): string => `src/tests/world/fakes/${provider}/payloads/a.json`;
const spec = (provider: string): string => `src/tests/contract/${provider}/a.contract-spec.ts`;

test('a fake with fixtures has a contract spec that names it, by import, path or name', (t) => {
  const findings = judged(t, CONTRACT_GUARD_RULES, { files: {
    [payload('bank')]: '{}', [spec('bank')]: "import { server } from '../../world/fakes/bank/server';\n",
    [payload('mail')]: '{}', [spec('mail')]: "import { render } from '../../world/fakes/payload.service';\ntest('a', () => { render('mail', 'a'); });\n",
    [payload('post')]: '{}', [spec('post')]: "import { server } from '../../world/fakes/bank/server';\n",
    [payload('sms')]: '{}',
    [payload('push')]: '{}', [spec('push')]: "const file = 'src/tests/world/fakes/push/payloads/a.json';\n",
  } });
  assert.deepEqual(said(findings), [`BE_CONTRACT_UNGUARDED ${payload('post')}:1`, `BE_CONTRACT_UNGUARDED ${payload('sms')}:1`]);
  assert.match(findings[0]?.message ?? '', /^fakes\/post\/ serves payload fixtures but no contract spec guards them: none of the 1 contract spec\(s\)/u);
  assert.match(findings[1]?.message ?? '', /there is no src\/tests\/contract\/sms\/\*\.contract-spec\.ts\./u);
});
