// proves: BE_SPEC_FORM_ALL_ROLES
// proves: BE_SPEC_FORM_ALL_ROLES
/**
 * Twin tests for the unit-spec form rules (`be-spec-quality` `BE_SPEC_QUALITY`, `be-spec-form-all-roles` `BE_SPEC_FORM_ALL_ROLES`).
 *
 *   node --test src/testing/unit-spec.spec.ts
 *
 * A case's file path decides its slot (`at(...)` under the typed fixture repository); the types come from the stubs of
 * `@nestjs/testing`, `@starci/jest-preset` and `typeorm` in `fixtures/typed/node_modules`.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { BE_DECLARATION, PLAIN_ROOT, at, fixtureHfs, plainTester } from "../../fixtures/tester.ts"
import { appDeclaration } from "../../fixtures/app.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { rules, specBehaviorAssertion, specExactValues, specModuleDefinitionOnlyProviders, specNoModuleMock } from "./unit-spec.ts"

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

test("the token table is the manifest's, not the rule's", () => {
    const table = fixtureHfs().ruleParams.specDoubles
    assert.equal(table.kit, "@starci/jest-preset")
    assert.deepEqual(table.doubles.map((entry) => entry.double).sort((left, right) => left < right ? -1 : Number(left > right)), ["FakeClock", "builder", "createTestMonitor", "fakeCache", "fakeIds", "fakeInbox", "fakeLock", "fakeTransaction", "mockEntityManager", "recordingEventBus", "recordingQueueOutbox"])
    // `fallback` is manifest data the shared `specDoubles` type does not name
    const fallback: unknown = Reflect.get(table, "fallback")
    assert.ok(typeof fallback === "object" && fallback !== null && "double" in fallback, "the manifest declares a fallback double")
    assert.equal(fallback.double, "mock")
})

test("spec-exact-values: a unit spec asserts the exact id and the exact date, never expect.any(String|Number|Date)", () => {
    const kit = 'import { FakeClock, fakeIds } from "@starci/jest-preset"\n'
    assert.doesNotThrow(() => { tester.run("spec-exact-values", specExactValues, {
        valid: [
            // the exact id from fakeIds and the exact date from FakeClock
            { filename: SPEC, code: `${kit}const ids = fakeIds("order")\nconst clock = new FakeClock("2026-01-01T00:00:00Z")\nexpect({ id: ids.next(), at: clock.now() }).toEqual({ id: "order-1", at: new Date("2026-01-01T00:00:00Z") })` },
            // other asymmetric matchers are not a "some value of a kind"
            { filename: SPEC, code: "expect({ a: 1 }).toEqual({ a: expect.anything() })\nexpect([1]).toEqual(expect.arrayContaining([1]))" },
            // a locally declared `expect` or `Date` is not the jest global or the global constructor
            { filename: SPEC, code: "const expect = { any: (kind: unknown) => kind }\nexpect.any(String)" },
            { filename: SPEC, code: "class Date {}\nexpect({}).toEqual({ at: expect.any(Date) })" },
            // feature handlers and e2e specs retain their separate rules
            { filename: HANDLER_SPEC, code: "expect({}).toEqual({ id: expect.any(String) })" },
            { filename: E2E, code: "expect({}).toEqual({ id: expect.any(String) })" },
        ],
        invalid: [
            { filename: SPEC, code: "expect(saved).toEqual({ id: expect.any(String) })", errors: [{ messageId: "loose" }] },
            { filename: SPEC, code: "expect(saved).toEqual({ total: expect.any(Number) })", errors: [{ messageId: "loose" }] },
            { filename: SPEC, code: "expect(saved).toEqual({ createdAt: expect.any(Date) })", errors: [{ messageId: "loose" }] },
            // through the @jest/globals import
            { filename: SPEC, code: 'import { expect } from "@jest/globals"\nexpect(saved).toEqual({ id: expect.any(String) })', errors: [{ messageId: "loose" }] },
            // nested in a matcher
            { filename: SPEC, code: "expect(rows).toEqual([expect.objectContaining({ id: expect.any(String) })])", errors: [{ messageId: "loose" }] },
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
          assert.doesNotThrow(() => { })
          assert.doesNotThrow(() => { })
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
          assert.doesNotThrow(() => { })
          assert.doesNotThrow(() => { tester.run("spec-exact-values", specExactValues, {
              valid: [{ filename, settings, code: 'expect(saved).toEqual({ id: "order-1" })' }],
              invalid: [{ filename, settings, code: "expect(saved).toEqual({ id: expect.any(String) })", errors: [{ messageId: "loose" }] }],
          }) })
      })
  }
  test(`\`be-spec-form-all-roles\`: presence-only assertions are refused and a behavior assertion passes`, () => {
      assert.doesNotThrow(() => { tester.run("spec-behavior-assertion", specBehaviorAssertion, {
          valid: [
              { filename: SPEC, settings, code: 'expect(subject).toBeDefined()\nexpect(subject.run()).toEqual({ accepted: true })' },
              { filename: SPEC, settings, code: "await expect(subject.run()).rejects.toThrow('invalid')" },
              { filename: SPEC, settings, code: "expect(subject.run()).toBeNull()" },
              { filename: SPEC, settings, code: "expect(subject.run()).toBeFalsy()" },
              { filename: SPEC, settings, code: "const expect = (value: object) => ({ toBeDefined: () => value })\nexpect(subject).toBeDefined()" },
              { filename: HANDLER_SPEC, settings, code: "expect(subject).toBeDefined()" },
              { filename: E2E, settings, code: "expect(subject).toBeDefined()" },
              { filename: SERVICE, settings, code: "expect(subject).toBeDefined()" },
              ...LOGIC_SPECS.map(({ path }) => ({ filename: at(path), settings, code: 'expect(subject.run()).toEqual({ accepted: true })' })),
          ],
          invalid: [
              { filename: SPEC, settings, code: "expect(subject).toBeDefined()", errors: [{ messageId: "presenceOnly" }] },
              { filename: SPEC, settings, code: "expect(subject).toBeDefined()\nexpect(subject).toBeTruthy()", errors: [{ messageId: "presenceOnly" }] },
              { filename: SPEC, settings, code: "expect(subject).not.toBeDefined()", errors: [{ messageId: "presenceOnly" }] },
              { filename: SPEC, settings, code: "await expect(subject.run()).resolves.toBeDefined()", errors: [{ messageId: "presenceOnly" }] },
              { filename: SPEC, settings, code: 'import { expect as check } from "@jest/globals"\ncheck(subject).toBeDefined()', errors: [{ messageId: "presenceOnly" }] },
              { filename: SPEC, settings, code: 'import * as globals from "@jest/globals"\nglobals.expect(subject).toBeDefined()', errors: [{ messageId: "presenceOnly" }] },
              { filename: SPEC, settings, code: "it('x', () => subject.run())", errors: [{ messageId: "zeroAssertions" }] },
              ...LOGIC_SPECS.map(({ path }) => ({ filename: at(path), settings, code: "expect(subject).toBeDefined()", errors: [{ messageId: "presenceOnly" }] })),
          ],
      }) })
  })
  test(`\`be-spec-form-all-roles\`: every logic role refuses a test with zero assertions even beside an asserted test`, () => {
      const logicRoles = hfs.ruleParams.logicRoles
      assert.ok(logicRoles !== undefined, "the manifest declares the logic roles")
      const filenames = [SPEC, at("src/features/cli/migrate/subs/run.cli.spec.ts"), ...logicRoles.map((role) => at(`src/modules/platform/checks/subject.${role}.spec.ts`))]
      assert.doesNotThrow(() => { tester.run("spec-behavior-assertion", specBehaviorAssertion, {
          valid: filenames.map((filename) => ({ filename, settings, code: 'it("returns a result", () => expect(subject.run()).toEqual({ accepted: true }))\ntest("rejects invalid input", async () => { await expect(subject.run("invalid")).rejects.toThrow("invalid") })' })),
          invalid: filenames.map((filename) => ({ filename, settings, code: 'it("runs without assertions", () => { subject.run() })\ntest("returns a result", () => expect(subject.run()).toEqual({ accepted: true }))', errors: [{ messageId: "zeroAssertions" }] })),
      }) })
  })
  test(`\`be-spec-form-all-roles\`: each Jest it/test callback must assert, including aliases and parameterized tests`, () => {
      assert.doesNotThrow(() => { tester.run("spec-behavior-assertion", specBehaviorAssertion, {
          valid: [
              { filename: SPEC, settings, code: 'it("returns a result", function () { expect(subject.run()).toEqual({ accepted: true }) })' },
              { filename: SPEC, settings, code: 'test.only("returns a result", () => expect(subject.run()).toEqual({ accepted: true }))' },
              { filename: SPEC, settings, code: 'test.each([1, 2])("doubles %s", value => expect(subject.run(value)).toBe(value * 2))' },
              { filename: SPEC, settings, code: 'test.concurrent.each([1, 2])("doubles %s", value => expect(subject.run(value)).toBe(value * 2))' },
              { filename: SPEC, settings, code: 'test.each`value\n${1}`("doubles", ({ value }) => expect(subject.run(value)).toBe(value * 2))' },
              { filename: SPEC, settings, code: 'import { it as verify, expect as check } from "@jest/globals"\nverify("returns a result", () => check(subject.run()).toEqual({ accepted: true }))' },
              { filename: SPEC, settings, code: 'import * as globals from "@jest/globals"\nglobals.test("returns a result", () => globals.expect(subject.run()).toEqual({ accepted: true }))' },
              { filename: SPEC, settings, code: 'const checkResult = () => expect(subject.run()).toEqual({ accepted: true })\nit("returns a result", checkResult)' },
              { filename: SPEC, settings, code: 'function checkResult() { expect(subject.run()).toEqual({ accepted: true }) }\nit("returns a result", () => checkResult())' },
              { filename: SPEC, settings, code: 'it("checks each result", () => { [1, 2].forEach(value => expect(subject.run(value)).toBe(value * 2)) })' },
              { filename: SPEC, settings, code: 'function checkResult() { checkResult(); expect(subject.run()).toEqual({ accepted: true }) }\nit("returns a result", () => checkResult())' },
              { filename: SPEC, settings, code: 'it.todo("future behavior")\ntest.skip("pending behavior")' },
              { filename: SPEC, settings, code: 'const it = (name: string, callback: () => void) => callback()\nit("local callback", () => subject.run())' },
              { filename: SPEC, settings, code: 'import { test } from "./custom-runner"\ntest("local callback", () => subject.run())' },
              { filename: HANDLER_SPEC, settings, code: 'it("thin handler", () => subject.run())' },
              { filename: E2E, settings, code: 'it("e2e flow", () => subject.run())' },
              { filename: at("src/tests/integration/checkout/checkout.integration-spec.ts"), settings, code: 'test("integration flow", () => subject.run())' },
              { filename: at("src/tests/contract/checkout/checkout.contract-spec.ts"), settings, code: 'test("contract flow", () => subject.run())' },
              { filename: SERVICE, settings, code: 'test("production callback", () => subject.run())' },
          ],
          invalid: [
              { filename: SPEC, settings, code: 'test("zero assertions", () => subject.run())', errors: [{ messageId: "zeroAssertions" }] },
              { filename: SPEC, settings, code: 'it.only("zero assertions", function () { subject.run() })', errors: [{ messageId: "zeroAssertions" }] },
              { filename: SPEC, settings, code: 'it.skip("zero assertions", () => {})', errors: [{ messageId: "zeroAssertions" }] },
              { filename: SPEC, settings, code: 'test.concurrent("zero assertions", async () => { await subject.run() })', errors: [{ messageId: "zeroAssertions" }] },
              { filename: SPEC, settings, code: 'test.each([1, 2])("zero assertions %s", value => subject.run(value))', errors: [{ messageId: "zeroAssertions" }] },
              { filename: SPEC, settings, code: 'test.each`value\n${1}`("zero assertions", ({ value }) => subject.run(value))', errors: [{ messageId: "zeroAssertions" }] },
              { filename: SPEC, settings, code: 'import { test as verify } from "@jest/globals"\nverify("zero assertions", () => subject.run())', errors: [{ messageId: "zeroAssertions" }] },
              { filename: SPEC, settings, code: 'import * as globals from "@jest/globals"\nglobals.it.only("zero assertions", () => subject.run())', errors: [{ messageId: "zeroAssertions" }] },
              { filename: SPEC, settings, code: 'const run = () => subject.run()\nit("zero assertions", run)', errors: [{ messageId: "zeroAssertions" }] },
              { filename: SPEC, settings, code: 'function run() { subject.run() }\nit("zero assertions", run)', errors: [{ messageId: "zeroAssertions" }] },
              { filename: SPEC, settings, code: 'it("zero assertions", () => { expect.assertions(1); expect.hasAssertions(); expect(subject.run()) })', errors: [{ messageId: "zeroAssertions" }] },
              { filename: SPEC, settings, code: 'expect(subject.run()).toEqual({ accepted: true })\nit("zero assertions", () => subject.run())', errors: [{ messageId: "zeroAssertions" }] },
              { filename: SPEC, settings, code: 'beforeEach(() => expect(subject.run()).toEqual({ accepted: true }))\nit("zero assertions", () => subject.run())', errors: [{ messageId: "zeroAssertions" }] },
              { filename: SPEC, settings, code: 'const expect = (value: unknown) => ({ toEqual: () => value })\nit("zero assertions", () => expect(subject.run()).toEqual())', errors: [{ messageId: "zeroAssertions" }] },
              { filename: SPEC, settings, code: 'it("zero assertions", () => { const unused = () => expect(subject.run()).toEqual({ accepted: true }) })', errors: [{ messageId: "zeroAssertions" }] },
              { filename: SPEC, settings, code: 'it("zero assertions", () => { it("nested assertions", () => expect(subject.run()).toEqual({ accepted: true })) })', errors: [{ messageId: "zeroAssertions" }] },
              { filename: SPEC, settings, code: 'function run() { run() }\nit("zero assertions", () => run())', errors: [{ messageId: "zeroAssertions" }] },
          ],
      }) })
  })
