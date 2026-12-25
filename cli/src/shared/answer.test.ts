import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { answerEnvelope } from "./output.js"
import { locateTree } from "./tree.js"

void test("the envelope says ok as the exit code does: a red verdict is not ok and still carries its report", () => {
    assert.deepEqual(answerEnvelope("starci/x", { data: { n: 1 }, message: "" }), { schema: "starci/x", ok: true, data: { n: 1 } })
    assert.deepEqual(answerEnvelope("starci/x", { data: { n: 1 }, message: "", exitCode: 0 }), { schema: "starci/x", ok: true, data: { n: 1 } })
    for (const exitCode of [1, 2]) assert.deepEqual(answerEnvelope("starci/x", { data: { n: 1 }, message: "", exitCode }), { schema: "starci/x", ok: false, data: { n: 1 } })
})

void test("an hfs.json that is no JSON is refused with its path, from any folder below it", () => {
    const root = mkdtempSync(join(tmpdir(), "starci-tree-"))
    try {
        const below = join(root, "a", "b")
        mkdirSync(below, { recursive: true })
        writeFileSync(join(root, "hfs.json"), "")
        assert.throws(() => locateTree(below), (error: Error & { code?: string }) => error.code === "CLI_HFS_JSON_UNREADABLE" && error.message.includes(join(root, "hfs.json")))
        writeFileSync(join(root, "hfs.json"), JSON.stringify({ kind: "app" }))
        assert.deepEqual(locateTree(below), { tree: "app", root })
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})
