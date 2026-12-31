// proves: BE_SPEC_QUALITY
// proves: BE_SPEC_QUALITY
import test from "node:test"
import tsParser from "@typescript-eslint/parser"
import { appDeclaration } from "../../fixtures/app.ts"
import { BE_DECLARATION, PLAIN_ROOT, at } from "../../fixtures/tester.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { specNoSourceRead } from "./spec-quality.ts"
import { noWiringInFlowSpec } from "./e2e-flow.ts"
import { noCallOnlySpec } from "./testing.ts"
import { canonRuleTester } from "../../fixtures/rule-tester.ts"

const tester = canonRuleTester({
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module" },
})
const UNIT = at("src/modules/domain/order/order.service.spec.ts")
const FLOW = at("src/tests/e2e/checkout/project-purchase.e2e-spec.ts")

const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, PLAIN_ROOT)
  const settings = { starci: { hfs } }

  test(`\`be-spec-quality\` accepts behavioral file reads and rejects source-reading specs`, () => {
      tester.run("spec-no-source-read", specNoSourceRead, {
          valid: [{
              filename: UNIT,
              settings,
              code: "import { readFileSync } from 'node:fs'\nexpect(readFileSync(join(outputDir, 'receipt.json'), 'utf8')).toBe('saved')",
          }],
          invalid: [{
              filename: UNIT,
              settings,
              code: "import { readFileSync } from 'node:fs'\nexpect(readFileSync('src/modules/domain/order/order.service.ts', 'utf8')).toContain('save')",
              errors: [{ messageId: "read" }],
          }],
      })
  })

  test(`\`be-spec-quality\` accepts shared world boot and rejects wiring inside a flow`, () => {
      tester.run("no-wiring-in-flow-spec", noWiringInFlowSpec, {
          valid: [{
              filename: FLOW,
              settings,
              code: "import { useTestWorld } from '../../world/use-test-world'\nconst world = useTestWorld()",
          }],
          invalid: [{
              filename: FLOW,
              settings,
              code: "import { Test } from '@nestjs/testing'\nconst moduleRef = await Test.createTestingModule({ imports: [] }).compile()",
              errors: [{ messageId: "wiring" }],
          }],
      })
  })

  test(`\`be-spec-quality\` accepts a result assertion and rejects a call-only spec`, () => {
      tester.run("no-call-only-spec", noCallOnlySpec, {
          valid: [{
              filename: UNIT,
              settings,
              code: "it('charges the order', () => { expect(result.total).toBe(5000); expect(payments.charge).toHaveBeenCalledWith(5000) })",
          }],
          invalid: [{
              filename: UNIT,
              settings,
              code: "it('charges the order', () => { expect(payments.charge).toHaveBeenCalledWith(5000) })",
              errors: [{ messageId: "callOnly" }],
          }],
      })
  })
