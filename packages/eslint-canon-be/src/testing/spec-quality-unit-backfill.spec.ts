// proves: BE_SPEC_QUALITY
import test from "node:test"
import { BE_DECLARATION, PLAIN_ROOT, at, plainTester } from "../../fixtures/tester.ts"
import { appDeclaration } from "../../fixtures/app.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { specNoSkip } from "./spec-no-skip.ts"
import { specExactValues, specModuleDefinitionOnlyProviders, specNoModuleMock } from "./unit-spec.ts"

const tester = plainTester()
const SPEC = at("src/modules/domain/order/order.service.spec.ts")
const NEST = 'import { Test } from "@nestjs/testing"\nimport { OrderService } from "./order.service"\n'
const BUILT = `${NEST}it("returns the exact result", async () => {
    const moduleRef = await Test.createTestingModule({ providers: [OrderService] }).compile()
    const service = moduleRef.get(OrderService)
    expect(service.run()).toEqual({ accepted: true })
})`
const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, PLAIN_ROOT)
  const settings = { starci: { hfs } }

  test(`\`be-spec-quality\`: a unit testing module declares providers without importing modules`, () => {
      tester.run("spec-module-definition-only-providers", specModuleDefinitionOnlyProviders, {
          valid: [{ filename: SPEC, settings, code: BUILT }],
          invalid: [{ filename: SPEC, settings, code: `${NEST}Test.createTestingModule({ imports: [OrderService], providers: [] })`, errors: [{ messageId: "imports" }] }],
      })
  })

  test(`\`be-spec-quality\`: a unit spec provides collaborators instead of mocking their modules`, () => {
      tester.run("spec-no-module-mock", specNoModuleMock, {
          valid: [{ filename: SPEC, settings, code: 'import { jest } from "@jest/globals"\njest.fn()' }],
          invalid: [{ filename: SPEC, settings, code: 'import { jest } from "@jest/globals"\njest.mock("./order.repository")', errors: [{ messageId: "moduleMock" }] }],
      })
  })

  test(`\`be-spec-quality\`: unit assertions name the exact generated identifier`, () => {
      tester.run("spec-exact-values", specExactValues, {
          valid: [{ filename: SPEC, settings, code: 'expect(saved).toEqual({ id: "order-1" })' }],
          invalid: [{ filename: SPEC, settings, code: "expect(saved).toEqual({ id: expect.any(String) })", errors: [{ messageId: "loose" }] }],
      })
  })

  test(`\`be-spec-quality\`: every declared unit test runs`, () => {
      tester.run("spec-no-skip", specNoSkip, {
          valid: [{ filename: SPEC, settings, code: 'it("returns the result", () => { expect(1).toBe(1) })' }],
          invalid: [{ filename: SPEC, settings, code: 'it.skip("returns the result", () => { expect(1).toBe(1) })', errors: [{ messageId: "skip" }] }],
      })
  })
