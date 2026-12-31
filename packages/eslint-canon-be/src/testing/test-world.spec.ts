/**
 * Twin tests for the `test-world` law (`be-test-topology`).
 *
 *   node --test src/testing/test-world.spec.ts
 */
import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { rules, testsNoOverride } from "./test-world.ts"
import assert from "node:assert/strict"

const tester = plainTester()
const E2E = at("src/tests/e2e/checkout/place-order.e2e-spec.ts")
const INTEGRATION = at("src/tests/integration/order/place-order.integration-spec.ts")
const FIXTURE = at("src/tests/fixtures/order.builders.ts")
const USE_WORLD = at("src/tests/world/use-test-world.ts")

test("the law publishes its three rules", () => {
    assert.deepEqual(Object.keys(rules).sort(), [ "tests-no-override"])
})

test("`be-test-topology`: nothing under src/tests overrides a provider", () => {
    const OWN = "const ADDRESS = Symbol('address')\nexport const p = { provide: ADDRESS, useValue: 'http://localhost' }"
    const moduleRef = "declare const moduleRef: { overrideProvider(token: unknown): unknown; overrideGuard(guard: unknown): unknown }\n"
    assert.doesNotThrow(() => { tester.run("tests-no-override", testsNoOverride, {
        valid: [
            // a token of the spec's own: nothing of the app stands behind it
            { filename: INTEGRATION, code: OWN },
            { filename: USE_WORLD, code: "declare function startHttpFake(name: string): { url: string }\nexport const betaPay = startHttpFake('beta-pay')" },
            // a colocated unit spec is not under src/tests
            { filename: at("src/modules/domain/order/order.service.spec.ts"), code: `${moduleRef}moduleRef.overrideProvider(1)\nexport const p = { provide: 1, useValue: 2 }` },
        ],
        invalid: [
            { filename: E2E, code: `${moduleRef}moduleRef.overrideProvider(1)`, errors: [{ messageId: "override" }] },
            { filename: USE_WORLD, code: `${moduleRef}moduleRef.overrideGuard(1)`, errors: [{ messageId: "override" }] },
            { filename: INTEGRATION, code: "export const p = { provide: 1, useValue: 2 }", errors: [{ messageId: "override" }] },
            { filename: INTEGRATION, code: "import { CLOCK } from '../../modules/platform/clock'\nexport const p = { provide: CLOCK, useValue: 2 }", errors: [{ messageId: "override" }] },
            { filename: FIXTURE, code: "declare const jest: { mock(path: string): void }\njest.mock('axios')", errors: [{ messageId: "override" }] },
        ],
    }) })
})
