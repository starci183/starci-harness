// proves: BE_ERROR_HOME
// proves: BE_SCHEMA_PLACE
// proves: BE_JOB_WRITE_OUTSIDE_OWNER
// proves: BE_PROJECTION_WRITE_OWNER
// proves: BE_PROJECTION_SHAPE
// proves: BE_EVENT_CONSUMER_SHAPE
// proves: BE_EVENT_BUS_SHAPE
import test from 'node:test';
import { withTypeScriptProgramRun } from '../typescript-programs.mjs';
import { checkDoorOwners } from './mold-door-owners.mjs';
import { cases, judgeRule, type Suite } from '../../../../test/helpers/mold-door-cases.mjs';

const CASES = cases('owners');

const SUITE: Suite = {
  check: checkDoorOwners,
  codes: {
    'error-home': 'BE_ERROR_HOME', 'error-family-shape': 'BE_ERROR_HOME', 'schema-place': 'BE_SCHEMA_PLACE', 'schema-file-values-only': 'BE_SCHEMA_PLACE',
    'job-write-owner': 'BE_JOB_WRITE_OUTSIDE_OWNER', 'projection-write-owner': 'BE_PROJECTION_WRITE_OWNER', 'projection-shape': 'BE_PROJECTION_SHAPE',
    'event-consumer-shape': 'BE_EVENT_CONSUMER_SHAPE', 'event-dedupe-key': 'BE_EVENT_BUS_SHAPE',
  },
  logic: { 'projection-shape': ['apiRecompute'], 'event-consumer-shape': ['noEventId'] },
  declaration: {
    apps: [{ name: 'api', kind: 'api' }, { name: 'cli', kind: 'cli' }],
    connections: [{ name: 'core', envPrefix: 'CORE_DB', owner: 'api', isolation: 'database' }],
    patterns: ['webhooks', 'realtime', 'event-bus', 'queue', 'projection', 'fenced-job'],
  },
  apps: [{ name: 'api', kind: 'api' }, { name: 'cli', kind: 'cli' }],
};

// One program run for the cases of a rule, as a check opens one around its work: the compiler's library files are parsed once for all its fixtures.
for (const rule of Object.keys(SUITE.codes)) {
  test(`${SUITE.codes[rule]}: every case of the ${rule} mold`, (t) => withTypeScriptProgramRun(() => judgeRule(t, SUITE, CASES, rule)));
}
