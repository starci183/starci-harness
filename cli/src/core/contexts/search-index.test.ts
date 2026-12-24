import assert from "node:assert/strict"
import test from "node:test"
import { keptVectors } from "./search-index.js"

void test("a build keeps its own vectors and the ones other checkouts left, so two branches never embed each other's chunks again", () => {
    const cached = new Map([
        ["shared", "s"],
        ["other-branch", "o"],
        ["mine", "m"],
    ])
    assert.deepEqual(keptVectors(["mine", "shared", "mine"], cached), { mine: "m", shared: "s", "other-branch": "o" })
})

void test("the vectors of others stay up to a bound, the latest used first", () => {
    const cached = new Map([["mine", "m"], ...Array.from({ length: 9 }, (_, index): [string, string] => [`other-${String(index)}`, "o"])])
    assert.deepEqual(Object.keys(keptVectors(["mine"], cached)), ["mine", "other-0", "other-1", "other-2"])
})
