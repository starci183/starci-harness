// The catalog gate: the one-owner gaps over a made catalog, and the harness itself green. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { judgeCatalog, oneOwnerGaps } from "./catalog-gate.js"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..")

void test("one code has one rule", () => {
    assert.deepEqual(oneOwnerGaps([{ id: "a", codes: ["A"] }, { id: "b", codes: ["A", "B"] }]).map((found) => found.subject), ["A"])
})

void test("the catalog, the capability owners and the contract of this harness have no gap", () => {
    assert.deepEqual(judgeCatalog(ROOT).map((found) => `${found.code}: ${found.detail}`), [])
})
