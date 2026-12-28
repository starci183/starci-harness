// proves: BE_TRANSPORT_SHAPE
// proves: BE_CLI_OWNER
// proves: BE_CLI_CLIENT_BOUNDARY
// proves: BE_UPLOAD_BUFFERED
// proves: BE_CQRS_SHAPE
// proves: BE_LOGGER_REQUIRED
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadArchitectureConfig } from '../runtime/scripts/hfs/architecture/config.mjs';
import { buildTypeScriptContext } from '../runtime/scripts/hfs/architecture/typescript.mjs';
import type { CheckInput } from '../runtime/scripts/hfs/architecture/hfs-graph.mjs';
import { archFixture, ts } from './helpers/hfs-arch-fixture.mjs';
import { checkDoorImports } from '../runtime/scripts/hfs/architecture/mold-door-imports.mjs';
import { checkDoorOwnership } from '../runtime/scripts/hfs/architecture/mold-door-ownership.mjs';
import { cases, judgeRule, type Suite } from './helpers/mold-door-cases.mjs';

const CASES = cases('imports');

const SUITE: Suite = {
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

for (const rule of Object.keys(SUITE.codes)) {
  test(`${SUITE.codes[rule]}: every case of the ${rule} mold`, (t) => judgeRule(t, SUITE, CASES, rule));
}

test('BE_TRANSPORT_SHAPE: a bus written as imported from @nestjs/cqrs is the bus even where the package is not installed', (t) => {
  const file = 'src/features/api/plan/transport/http/plan.controller.ts';
  const root = archFixture(t, { declaration: SUITE.declaration, apps: SUITE.apps ?? [], files: {
    [file]: [
      'import type { CommandBus, QueryBus } from "@nestjs/cqrs"',
      'import { Controller, Inject } from "@nestjs/common"',
      'import type { EventBus } from "@nestjs/cqrs"',
      '@Controller() export class PlanController {',
      '  constructor(@Inject("c") private readonly commands: CommandBus, @Inject("q") private readonly queries: QueryBus, @Inject("e") private readonly events: EventBus) {}',
      '}',
    ].join('\n'),
  } });
  const config = loadArchitectureConfig(root);
  const { violations } = checkDoorImports({ config, context: buildTypeScriptContext(config, ts) } as unknown as CheckInput);
  const injected = violations.filter((found) => found.message.includes('is injected into a transport class'));
  assert.equal(injected.length, 1, JSON.stringify(injected));
  assert.match(injected[0]?.message ?? '', /events: EventBus/u);
});
