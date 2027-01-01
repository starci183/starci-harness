import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { setSetting } from "./config-settings.js"
import { loadLaneRules } from "../../shared/config/lanes.js"
import { locateInfra } from "../../shared/config/infra.js"
import { loadTelegram } from "../../shared/integration/telegram.js"

void test("config reads shipped settings, writes sparse private overrides and rejects invalid changes atomically", () => {
    const root = mkdtempSync(join(tmpdir(), "private-settings-"))
    const saved = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = root
    try {
        const tree = dirname(locateInfra())
        const initial = loadLaneRules()
        assert.deepEqual([initial.reap?.graceMinutes, initial.janitor?.idleHours], [10, 6])
        assert.ok(!existsSync(join(root, ".config")))
        const written = setSetting("lanes.janitor.idleHours", 2, tree)
        assert.ok(written.file.startsWith(root))
        assert.equal(readFileSync(written.file, "utf8").trim(), "janitor:\n  idleHours: 2")
        assert.throws(() => setSetting("lanes.janitor.idleHours", -1, tree), /refused/u)
        assert.deepEqual(loadLaneRules().janitor, { ...initial.janitor, idleHours: 2 }, "a private field keeps the rest of its block")
        assert.throws(() => setSetting("lanes.janitor.nowhere", 1, tree))
        assert.throws(() => setSetting("heavy.pageLimitMb", 1, tree), /names no settings file/u)
        // A file written by hand with a key no setting has; one that is no settings file is not read at all.
        writeFileSync(join(root, ".config", "heavy.yaml"), "pageLimitMb: 2")
        assert.equal(loadLaneRules().janitor?.idleHours, 2)
        writeFileSync(written.file, "unknownKey: 2")
        assert.throws(() => loadLaneRules(), /unknownKey/u)
    } finally {
        if (saved === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = saved
        rmSync(root, { recursive: true, force: true })
    }
})

void test("a setting of a file of the tree or of telegram.yaml goes to the file that owns it", () => {
    const root = mkdtempSync(join(tmpdir(), "tree-settings-"))
    const saved = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = root
    try {
        const tree = dirname(locateInfra())
        for (const [name, owner] of [["host", "infra/host/services.yaml"], ["vps", "infra/vps/policy.yaml"], ["uat", "cli/data/uat.yaml"], ["hotfix", "cli/data/hotfix.yaml"]] as const) {
            assert.throws(() => setSetting(`${name}.nowhere.key`, 1, tree), (error: Error) => error.message.replaceAll("\\", "/").includes(`${owner} holds no setting`), owner)
        }
        const written = setSetting("telegram.pollSeconds", 7, tree)
        assert.equal(written.file, join(root, ".config", "telegram.yaml"))
        assert.equal(loadTelegram().pollSeconds, 7)
        assert.notEqual(written.previous, 7)
    } finally {
        if (saved === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = saved
        rmSync(root, { recursive: true, force: true })
    }
})
