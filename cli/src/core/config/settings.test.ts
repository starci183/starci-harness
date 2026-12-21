import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { getSetting, listSettings, setSetting } from "./settings.js"
import { readHeavyRules } from "../resources/heavy.js"
import { loadSlotRules } from "../resources/slots.js"
import { locateOps } from "./ops.js"

void test("config reads shipped settings, writes sparse private overrides and rejects invalid changes atomically", () => {
    const root = mkdtempSync(join(tmpdir(), "private-settings-"))
    const saved = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = root
    try {
        const ops = locateOps()
        const initial = readHeavyRules()
        assert.equal(initial.memoryLimitMb, 81920)
        assert.equal(initial.workload?.eslint?.perFileMb, 0.75)
        assert.equal(initial.coordinator?.safetyFactor, 1.2)
        assert.equal(initial.coordinator.baseMb.gate, 1024)
        assert.equal(loadSlotRules().kinds.gate?.count, 3)
        assert.ok(!existsSync(join(root, ".config")))
        assert.equal(getSetting("resources.memoryLimitMb", ops).value, 81920)
        assert.equal(getSetting("resources.memoryLimitMb", ops).source, "core")
        const written = setSetting("resources.memoryLimitMb", 2, ops)
        assert.ok(written.file.startsWith(root))
        assert.equal(readFileSync(written.file, "utf8").trim(), "memoryLimitMb: 2")
        assert.throws(() => setSetting("resources.memoryLimitMb", 0, ops), /refused/u)
        assert.equal(readHeavyRules().memoryLimitMb, 2)
        assert.equal(getSetting("resources.memoryLimitMb", ops).value, 2)
        assert.equal(getSetting("resources.memoryLimitMb", ops).source, "override")
        assert.equal(getSetting("resources.pageBudgetMb", ops).source, "core")
        setSetting("tasks.baseMb.gate", 1100, ops)
        assert.equal(getSetting("tasks.baseMb.gate", ops).value, 1100)
        assert.ok(listSettings(["slots", "liveness", "heavy", "tasks"], ops).some((row) => row.key === "heavy.workload.tsc.perFileMb"))
    } finally {
        if (saved === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = saved
        rmSync(root, { recursive: true, force: true })
    }
})
