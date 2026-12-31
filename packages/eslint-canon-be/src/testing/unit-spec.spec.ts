/**
 * Twin tests for the unit-spec form rules (`be-spec-quality` `BE_SPEC_QUALITY`, `be-spec-form-all-roles` `BE_SPEC_FORM_ALL_ROLES`).
 *
 *   node --test src/testing/unit-spec.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { BE_DECLARATION, PLAIN_ROOT, at, plainTester } from "../../fixtures/tester.ts"
import { appDeclaration } from "../../fixtures/app.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { rules, specModuleDefinitionOnlyProviders, specNoModuleMock } from "./unit-spec.ts"

const tester = plainTester()
const SPEC = at("src/modules/domain/order/order.service.spec.ts")
const HANDLER_SPEC = at("src/features/api/checkout/application/start-checkout.handler.spec.ts")
const SERVICE = at("src/modules/domain/order/order.service.ts")
const E2E = at("src/tests/e2e/checkout/project-enroll.e2e-spec.ts")

const NEST = 'import { Test } from "@nestjs/testing"\nimport { OrderService } from "./order.service"\n'

test("every rule this law declares is exported under its published name", () => {
    for (const [name, rule] of Object.entries(rules)) assert.ok(rule?.meta && rule.create, `${name} is not a rule`)
})

test("spec-module-definition-only-providers: no imports key and no override in the testing module", () => {
    assert.doesNotThrow(() => { tester.run("spec-module-definition-only-providers", specModuleDefinitionOnlyProviders, {
        valid: [
            { filename: SPEC, code: `${NEST}Test.createTestingModule({ providers: [OrderService, { provide: "X", useValue: 1 }] })` },
            // feature handler specs and e2e modules are other rules' business
            { filename: HANDLER_SPEC, code: `${NEST}Test.createTestingModule({ imports: [OrderService] }).overrideProvider(1)` },
            { filename: E2E, code: `${NEST}Test.createTestingModule({ imports: [OrderService] })` },
        ],
        invalid: [
            { filename: SPEC, code: `${NEST}Test.createTestingModule({ imports: [OrderService], providers: [] })`, errors: [{ messageId: "imports" }] },
            { filename: SPEC, code: `${NEST}Test.createTestingModule({ providers: [OrderService] }).overrideProvider("X").useValue(1)`, errors: [{ messageId: "override" }] },
            { filename: SPEC, code: `${NEST}Test.createTestingModule({ providers: [] }).overrideGuard("X").useValue(1)`, errors: [{ messageId: "override" }] },
            { filename: SPEC, code: "declare const b: { overrideModule(x: unknown): void; overrideFilter(x: unknown): void; overridePipe(x: unknown): void; overrideInterceptor(x: unknown): void }\nb.overrideModule(1)\nb.overrideFilter(1)\nb.overridePipe(1)\nb.overrideInterceptor(1)", errors: [{ messageId: "override" }, { messageId: "override" }, { messageId: "override" }, { messageId: "override" }] },
        ],
    }) })
})

test("spec-no-module-mock: a unit spec replaces no module, its own or a library's", () => {
    const JEST = "declare const jest: { mock(m: string): void; doMock(m: string): void; unstable_mockModule(m: string): void; requireMock(m: string): unknown; setMock(m: string, v: unknown): void; fn(): void }\n"
    assert.doesNotThrow(() => { tester.run("spec-no-module-mock", specNoModuleMock, {
        valid: [
            { filename: SPEC, code: `${JEST}jest.fn()` },
            // a local object that merely has that name is not the jest object
            { filename: SPEC, code: "function run() {\n  const jest = { mock: (m: string) => m }\n  return jest.mock('x')\n}\nexport { run }" },
            // the other spec kinds are judged by their own rules
            { filename: E2E, code: `${JEST}jest.mock("./a")` },
            { filename: SERVICE, code: `${JEST}jest.mock("./a")` },
        ],
        invalid: [
            { filename: SPEC, code: `${JEST}jest.mock("./order.repository")`, errors: [{ messageId: "moduleMock" }] },
            { filename: SPEC, code: `${JEST}jest.mock("keycloak-admin-client")`, errors: [{ messageId: "moduleMock" }] },
            { filename: SPEC, code: `${JEST}jest.doMock("axios")`, errors: [{ messageId: "moduleMock" }] },
            { filename: SPEC, code: `${JEST}jest.unstable_mockModule("ioredis")`, errors: [{ messageId: "moduleMock" }] },
            { filename: SPEC, code: `${JEST}jest.requireMock("@aws-sdk/client-s3")`, errors: [{ messageId: "moduleMock" }] },
            { filename: SPEC, code: `${JEST}jest.setMock("./a", {})`, errors: [{ messageId: "moduleMock" }] },
            { filename: SPEC, code: 'import { jest } from "@jest/globals"\njest.mock("./a")', errors: [{ messageId: "moduleMock" }] },
            // a handler spec is a finding elsewhere, and here too if it mocks a module
            { filename: HANDLER_SPEC, code: `${JEST}jest.mock("./a")`, errors: [{ messageId: "moduleMock" }] },
        ],
    }) })
})

const LOGIC_SPECS = [
    { role: "policy", path: "src/modules/domain/order/order.policy.spec.ts", stem: "order.policy" },
    { role: "mapper", path: "src/modules/domain/order/order.mapper.spec.ts", stem: "order.mapper" },
    { role: "guard", path: "src/modules/platform/auth/session.guard.spec.ts", stem: "session.guard" },
    { role: "client", path: "src/modules/integrations/mail/mail.client.spec.ts", stem: "mail.client" },
]

const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, PLAIN_ROOT)
  const settings = { starci: { hfs } }
  for (const { role, path, stem } of LOGIC_SPECS) {
      test(`\`be-spec-form-all-roles\`: ${role} specs use the same Nest construction, provider and double rules`, () => {
          const filename = at(path)
          const head = `import { Test } from "@nestjs/testing"\nimport { Subject } from "./${stem}"\n`
          const built = `${head}it("returns the exact result", async () => {\nconst moduleRef = await Test.createTestingModule({ providers: [Subject] }).compile()\nconst subject = moduleRef.get(Subject)\nexpect(subject.run()).toEqual({ accepted: true })\n})`
          assert.doesNotThrow(() => { tester.run("spec-module-definition-only-providers", specModuleDefinitionOnlyProviders, {
              valid: [{ filename, settings, code: built }],
              invalid: [
                  { filename, settings, code: `${head}Test.createTestingModule({ imports: [Subject], providers: [] })`, errors: [{ messageId: "imports" }] },
                  { filename, settings, code: `${head}Test.createTestingModule({ providers: [Subject] }).overrideProvider("PORT")`, errors: [{ messageId: "override" }] },
              ],
          }) })
          assert.doesNotThrow(() => { tester.run("spec-no-module-mock", specNoModuleMock, {
              valid: [{ filename, settings, code: 'import { jest } from "@jest/globals"\njest.fn()' }],
              invalid: [
                  { filename, settings, code: `import { jest } from "@jest/globals"\njest.mock("./${stem}")`, errors: [{ messageId: "moduleMock" }] },
                  { filename, settings, code: 'import { jest } from "@jest/globals"\njest.doMock("openai")', errors: [{ messageId: "moduleMock" }] },
              ],
          }) })
      })
  }
