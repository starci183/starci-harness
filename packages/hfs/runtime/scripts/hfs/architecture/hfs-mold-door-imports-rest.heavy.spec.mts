// proves: BE_TRANSPORT_SHAPE
// proves: BE_CLI_OWNER
// proves: BE_CQRS_SHAPE
// proves: BE_LOGGER_REQUIRED
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadArchitectureConfig } from './config.mjs';
import { buildTypeScriptContext } from './typescript.mjs';
import type { CheckInput } from './hfs-graph.mjs';
import { withTypeScriptProgramRun } from '../typescript-programs.mjs';
import { archFixture, ts } from '../../../../test/helpers/hfs-arch-fixture.mjs';
import { checkDoorImports } from './mold-door-imports.mjs';
import { judgeRule } from '../../../../test/helpers/mold-door-cases.mjs';
import { CASES, FIRST_HALF, SUITE } from '../../../../test/helpers/mold-door-imports-suite.mjs';

// One program run for the cases of a rule, as a check opens one around its work: the compiler's library files are parsed once for all its fixtures.
for (const rule of Object.keys(SUITE.codes).filter((name) => !FIRST_HALF.includes(name))) {
  test(`${SUITE.codes[rule]}: every case of the ${rule} mold`, (t) => withTypeScriptProgramRun(() => judgeRule(t, SUITE, CASES, rule)));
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
