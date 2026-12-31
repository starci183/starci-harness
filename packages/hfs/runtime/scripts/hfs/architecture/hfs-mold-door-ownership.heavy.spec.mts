// proves: BE_AI_KEY_CUSTODY
// proves: BE_AI_GATEWAY_CLIENT
// proves: BE_TEST_TOPOLOGY
// proves: BE_DEFAULT_DENY
import test from 'node:test';
import { withTypeScriptProgramRun } from '../typescript-programs.mjs';
import { checkDoorOwnership } from './mold-door-ownership.mjs';
import { cases, judgeRule, type Suite } from '../../../../test/helpers/mold-door-cases.mjs';

const CASES = cases('ownership');

const SUITE: Suite = {
  check: checkDoorOwnership,
  codes: {
    'test-world-shape': 'BE_TEST_TOPOLOGY', 'provider-key-custody': 'BE_AI_KEY_CUSTODY',
    'ai-client-through-gateway': 'BE_AI_GATEWAY_CLIENT',
    'no-graphql-json': 'BE_TRANSPORT_SHAPE', 'no-untyped-body': 'BE_DEFAULT_DENY', 'public-needs-reason': 'BE_DEFAULT_DENY',
  },
  logic: { 'ai-client-through-gateway': ['inline', 'baseUrl', 'apiKey'], 'no-graphql-json': ['body', 'operation'], 'no-untyped-body': ['untyped', 'operationSwitch'] },
  declaration: {
    apps: [{ name: 'api', kind: 'api' }, { name: 'cli', kind: 'cli' }],
    connections: [{ name: 'core', envPrefix: 'CORE_DB', owner: 'api', isolation: 'database' }],
    patterns: ['webhooks', 'realtime', 'event-bus', 'queue', 'fenced-job'],
  },
  apps: [{ name: 'api', kind: 'api' }, { name: 'cli', kind: 'cli' }],
};

// One program run for the cases of a rule, as a check opens one around its work: the compiler's library files are parsed once for all its fixtures.
for (const rule of Object.keys(SUITE.codes)) {
  test(`${SUITE.codes[rule]}: every case of the ${rule} mold`, (t) => withTypeScriptProgramRun(() => judgeRule(t, SUITE, CASES, rule)));
}
