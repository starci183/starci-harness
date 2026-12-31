/**
 * Twin tests for the e2e-flow rules.
 *
 *   node --test src/testing/e2e-flow.spec.ts
 *
 * The valid cases carry most of the weight. Every rule fires only inside `*.e2e-spec.ts`, and a version that widened
 * to every spec would refuse the ordinary unit test, where a sleep is sometimes the thing under test and a
 * conditional is just code. Receivers are identified by type: a renamed bus or handler is still caught, and a lookalike
 * name is not.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { noWiringInFlowSpec, rules } from "./e2e-flow.ts"

const tester = plainTester()

const FLOW = at("src/tests/e2e/checkout/project-purchase.e2e-spec.ts")
const UNIT = at("src/modules/domain/billing/charge.spec.ts")

test("every rule this law declares is exported under its published name", () => {
  for (const [name, rule] of Object.entries(rules)) {
    assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
  }
})

test("contexts/code/test.md (per-file half): a flow boots through the shared setup, not a testing module of its own", () => {
  assert.doesNotThrow(() => {
    tester.run("no-wiring-in-flow-spec", noWiringInFlowSpec, {
      valid: [
        // the shape the law asks for: enter through the shared setup
        { filename: FLOW, code: "declare const bootWorld: () => Promise<object>\nconst world = await bootWorld()" },
        // `Test.createTestingModule` is legitimate where it belongs: the setup itself
        { filename: at("src/tests/e2e/setup/world.ts"), code: "import { Test } from '@nestjs/testing'\nawait Test.createTestingModule({ imports: [] }).compile()" },
        // a unit spec building its own narrow module is a different lane
        { filename: UNIT, code: "import { Test } from '@nestjs/testing'\nawait Test.createTestingModule({ providers: [] }).compile()" },
        // a lookalike `Test` that is not the Nest one
        { filename: FLOW, code: "declare const Test: { createTestingModule(options: object): void }\nTest.createTestingModule({})" },
      ],
      invalid: [
        {
          filename: FLOW,
          code: "import { Test } from '@nestjs/testing'\nconst moduleRef = await Test.createTestingModule({ imports: [] }).compile()",
          errors: [{ messageId: "wiring" }],
        },
        {
          filename: FLOW,
          code: "import { Test as Builder } from '@nestjs/testing'\nawait Builder.createTestingModule({ imports: [] }).compile()",
          errors: [{ messageId: "wiring" }],
        },
      ],
    })
  })
})
