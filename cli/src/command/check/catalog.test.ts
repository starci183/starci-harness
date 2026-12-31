// The catalog gate: a slot that names an unknown code, and the harness itself green. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { judgeCatalog, slotCodeGaps } from "./catalog-gate.js"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..")

void test("a slot names only codes that hfs holds", () => {
    const slots = [{ id: "a", rules: ["HFS_KNOWN", "HFS_K*"] }, { id: "b", rules: ["HFS_GONE"] }]
    assert.deepEqual(slotCodeGaps(slots, ["HFS_KNOWN"]).map((found) => found.subject), ["HFS_GONE"])
})

void test("the catalog, the capability owners and the contract of this harness have no gap", () => {
    assert.deepEqual(judgeCatalog(ROOT).map((found) => `${found.code}: ${found.detail}`), [])
})
