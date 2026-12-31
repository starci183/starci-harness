import assert from "node:assert/strict"
import test from "node:test"
import { markersIn } from "./markers.js"
import type { LooseningMarker } from "../../shared/config/policy.js"

void test("markers.ts preserves the non-zero --max-warnings warning-budget check while allowing --max-warnings=0", () => {
    const banned = new Set<LooseningMarker>(["gate-widening"])
    const badEq = markersIn("shell", "npx eslint --max-warnings=5 src/\n", banned)
    assert.equal(badEq.length, 1)
    assert.deepEqual(
        badEq.map((hit) => [hit.marker, hit.label]),
        [["gate-widening", "a warning budget"]],
    )

    const badSpace = markersIn("shell", "npx eslint --max-warnings 1 src/\n", banned)
    assert.equal(badSpace.length, 1)
    assert.deepEqual(
        badSpace.map((hit) => hit.marker),
        ["gate-widening"],
    )

    const zeroEq = markersIn("shell", "npx eslint --max-warnings=0 src/\n", banned)
    assert.deepEqual(zeroEq, [])
})
