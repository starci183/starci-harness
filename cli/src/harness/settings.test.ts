import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { getSetting, listSettings, setSetting } from "./settings.js"
import { locateOps } from "./ops.js"

void test("config reads shipped settings, writes sparse private overrides and rejects invalid changes atomically", () => {
    const root = mkdtempSync(join(tmpdir(), "private-settings-"))
    const saved = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = root
    try {
        const ops = locateOps()
        assert.equal(getSetting("resources.gbPerSlot", ops).value, 4)
        const written = setSetting("resources.gbPerSlot", 2, ops)
        assert.ok(written.file.startsWith(root))
        assert.equal(readFileSync(written.file, "utf8").trim(), "gbPerSlot: 2")
        assert.throws(() => setSetting("resources.gbPerSlot", 0, ops), /refused/u)
        assert.equal(getSetting("resources.gbPerSlot", ops).value, 2)
        setSetting("tasks.baseMb.gate", 1100, ops)
        assert.equal(getSetting("tasks.baseMb.gate", ops).value, 1100)
        assert.ok(listSettings(["routing", "slots", "liveness", "heavy", "tasks"], ops).some((row) => row.key === "heavy.workload.tsc.perFileMb"))
    } finally {
        if (saved === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = saved
        rmSync(root, { recursive: true, force: true })
    }
})
