// The cases and the suite of the import molds of the doors, shared by the two specs that judge them (hfs-mold-door-imports*.heavy.spec.mts).
import { checkDoorImports } from '../../runtime/scripts/hfs/architecture/mold-door-imports.mjs';
import { checkDoorOwnership } from '../../runtime/scripts/hfs/architecture/mold-door-ownership.mjs';
import { cases, type Suite } from './mold-door-cases.mjs';

export const CASES = cases('imports');

export const SUITE: Suite = {
  check: (input) => ({ violations: [...checkDoorImports(input).violations, ...checkDoorOwnership(input).violations] }),
  codes: {
    'door-lives-in-features': 'BE_TRANSPORT_SHAPE', 'no-capability-imports-features': 'BE_TRANSPORT_SHAPE', 'transport-is-thin': 'BE_TRANSPORT_SHAPE',
    'no-auth-use-guards': 'BE_DEFAULT_DENY', 'no-guard-injects-guard': 'BE_DEFAULT_DENY', 'own-jwks-only': 'BE_AUTH_JWT_OWN_JWKS',
    'no-framework-logger': 'BE_LOGGER_REQUIRED', 'no-model-call-in-e2e': 'BE_SPEC_QUALITY', 'e2e-uses-production-transport': 'BE_SPEC_QUALITY',
    'tests-infra-only-in-world': 'BE_TEST_TOPOLOGY', 'cli-client-boundary': 'BE_CLI_CLIENT_BOUNDARY', 'cli-owner': 'BE_CLI_OWNER',
    'no-buffered-upload': 'BE_UPLOAD_BUFFERED', 'no-event-bus': 'BE_CQRS_SHAPE',
  },
  // What the handler of a door does, and a callback registry, stay with the lint rule.
  logic: { 'transport-is-thin': ['none', 'many', 'branch', 'call', 'noReturn'], 'no-event-bus': ['registry'] },
  apps: [{ name: 'api', kind: 'api' }, { name: 'cli', kind: 'cli' }, { name: 'relay-cli', kind: 'client-cli' }],
  declaration: {
    apps: [{ name: 'api', kind: 'api' }, { name: 'cli', kind: 'cli' }, { name: 'relay-cli', kind: 'client-cli', package: '@acme/relay', bin: 'relay' }],
    kinds: ['api', 'cli', 'client-cli'],
    connections: [{ name: 'core', envPrefix: 'CORE_DB', owner: 'api', isolation: 'database' }],
    patterns: ['webhooks', 'realtime', 'event-bus', 'queue', 'fenced-job'],
  },
};

/** The rules hfs-mold-door-imports.heavy.spec.mts judges; its sibling judges every other rule of the suite. */
export const FIRST_HALF: readonly string[] = ['transport-is-thin', 'no-buffered-upload', 'cli-client-boundary', 'own-jwks-only', 'tests-infra-only-in-world'];
