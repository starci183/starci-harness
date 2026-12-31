// proves: BE_TEST_TOPOLOGY
import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { testsNoOverride } from "./test-world.ts"

const FLOW = at("src/tests/e2e/checkout/order.e2e-spec.ts")

test("the topology rule accepts the world and refuses a provider written in a flow", () => {
    plainTester().run("tests-no-override", testsNoOverride, {
        valid: [{ filename: FLOW, code: "export {};" }],
        invalid: [{ filename: FLOW, code: "export const p = { provide: 1, useValue: 2 };", errors: [{ messageId: "override" }] }],
    })
})
