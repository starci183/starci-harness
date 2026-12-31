// The catalog gate: the one-owner gaps over a made catalog, and the harness itself green. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { engineOfRule, judgeCatalog, oneOwnerGaps } from "./catalog-gate.js"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..")
const eslint = { kind: "eslint-be", id: "one" }

void test("the engine of a rule is made by its enforcers", () => {
    assert.equal(engineOfRule({}), "review")
    assert.equal(engineOfRule({ enforcers: [eslint] }), "code")
    assert.equal(engineOfRule({ enforcers: [eslint, { kind: "hfs", id: "two" }] }), "split")
})

void test("one condition has one rule, one code one rule, one enforcer one rule", () => {
    const rules = [
        { id: "a", code: "A", covers: "code/x", enforcers: [eslint] },
        { id: "b", code: "A", covers: "code/x", enforcers: [eslint] },
    ]
    assert.deepEqual(oneOwnerGaps({ rules }).map((found) => found.kind).sort((one, other) => one.localeCompare(other)), ["code-two-rules", "enforcer-two-rules", "rule-covers-duplicate"])
})

void test("the catalog, the capability owners and the contract of this harness have no gap", () => {
    assert.deepEqual(judgeCatalog(ROOT).red.map((found) => `${found.code}: ${found.detail}`), [])
})
