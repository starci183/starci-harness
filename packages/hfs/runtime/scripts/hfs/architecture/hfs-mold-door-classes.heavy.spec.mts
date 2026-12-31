// proves: BE_CQRS_SHAPE
// proves: BE_CLI_COMMAND_SHAPE
// proves: BE_REALTIME_SHAPE
// proves: BE_REALTIME_WRITES
import test from 'node:test';
import { withTypeScriptProgramRun } from '../typescript-programs.mjs';
import { checkDoorClasses } from './mold-door-classes.mjs';
import { cases, judgeRule, type Suite } from '../../../../test/helpers/mold-door-cases.mjs';

const CASES = cases('classes');

const SUITE: Suite = {
  check: checkDoorClasses,
  codes: {
    'handler-overrides-process': 'BE_CQRS_SHAPE', 'handler-is-thin': 'BE_CQRS_SHAPE', 'message-carries-params-only': 'BE_CQRS_SHAPE',
    'message-typed-result': 'BE_CQRS_SHAPE', 'no-use-case': 'BE_CQRS_SHAPE', 'cli-command-shape': 'BE_CLI_COMMAND_SHAPE',
    'realtime-shape': 'BE_REALTIME_SHAPE', 'realtime-read-only': 'BE_REALTIME_WRITES',
  },
  logic: { 'handler-is-thin': ['branch', 'body', 'call'], 'no-use-case': ['forwarder'] },
  apps: [{ name: 'api', kind: 'api' }, { name: 'cli', kind: 'cli' }, { name: 'relay-cli', kind: 'client-cli' }],
  declaration: {
    apps: [{ name: 'api', kind: 'api' }, { name: 'cli', kind: 'cli' }, { name: 'relay-cli', kind: 'client-cli', package: '@acme/relay', bin: 'relay' }],
    kinds: ['api', 'cli', 'client-cli'],
    connections: [{ name: 'core', envPrefix: 'CORE_DB', owner: 'api', isolation: 'database' }],
    patterns: ['webhooks', 'realtime', 'event-bus', 'queue', 'fenced-job'],
  },
};

// One program run for the cases of a rule, as a check opens one around its work: the compiler's library files are parsed once for all its fixtures.
for (const rule of Object.keys(SUITE.codes)) {
  test(`${SUITE.codes[rule]}: every case of the ${rule} mold`, (t) => withTypeScriptProgramRun(() => judgeRule(t, SUITE, CASES, rule)));
}
