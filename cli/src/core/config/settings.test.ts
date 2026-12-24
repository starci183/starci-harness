import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { getSetting, listSettings, setSetting } from "./settings.js"
import { readHeavyRules } from "./runtime-config.js"
import { loadSlotRules } from "../resources/slots.js"
import { locateInfra } from "./ops.js"
import { heavyDefaults } from "../../shared/heavy/rules.js"

void test("config reads shipped settings, writes sparse private overrides and rejects invalid changes atomically", () => {
    const root = mkdtempSync(join(tmpdir(), "private-settings-"))
    const saved = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = root
    try {
        const tree = dirname(locateInfra())
        const initial = readHeavyRules()
        assert.equal(initial.ramLimitMb, undefined, "the machine's own RAM, whatever its size")
        assert.equal(initial.pageLimitMb, 0)
        assert.deepEqual(initial.smoke, { minFreeMb: 8192, maxSeconds: 180, margin: 1.5, kinds: ["tsc", "eslint", "test", "build"] })
        assert.equal(initial.workload.eslint?.perFileMb, 0.75)
        assert.equal(loadSlotRules().kinds.gate?.count, 3)
        assert.ok(!existsSync(join(root, ".config")))
        assert.equal(getSetting("heavy.pageLimitMb", tree).value, 0)
        assert.equal(getSetting("heavy.pageLimitMb", tree).source, "core")
        const written = setSetting("heavy.pageLimitMb", 2, tree)
        assert.ok(written.file.startsWith(root))
        assert.equal(readFileSync(written.file, "utf8").trim(), "pageLimitMb: 2")
        assert.throws(() => setSetting("heavy.pageLimitMb", -1, tree), /refused/u)
        assert.equal(readHeavyRules().pageLimitMb, 2)
        assert.equal(getSetting("heavy.pageLimitMb", tree).value, 2)
        assert.equal(getSetting("heavy.pageLimitMb", tree).source, "override")
        assert.equal(getSetting("heavy.commitFloorMb", tree).source, "core")
        setSetting("heavy.smoke.maxSeconds", 60, tree)
        assert.deepEqual(readHeavyRules().smoke, { ...initial.smoke, maxSeconds: 60 }, "a private field keeps the rest of its block")
        assert.throws(() => setSetting("heavy.smoke.kinds", ["install"], tree), /refused/u, "a stopped install leaves work behind")
        assert.ok(listSettings(["slots", "heavy"], tree).some((row) => row.key === "heavy.workload.tsc.perFileMb"))
        // The word the first heavy.yaml is most likely to be written with by hand: the old name of the limit.
        writeFileSync(written.file, "memoryLimitMb: 2")
        assert.throws(() => readHeavyRules(), /heavy\.yaml/u)
    } finally {
        if (saved === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = saved
        rmSync(root, { recursive: true, force: true })
    }
})

void test("the tracked example of heavy.yaml says every default, and nothing else", () => {
    const example = fileURLToPath(new URL("../../../../.config.example/heavy.yaml", import.meta.url))
    assert.deepEqual(parse(readFileSync(example, "utf8")), heavyDefaults)
})

void test("a setting of a file of the tree or of telegram.yaml is read from the file that owns it", () => {
    const root = mkdtempSync(join(tmpdir(), "tree-settings-"))
    const saved = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = root
    try {
        const tree = dirname(locateInfra())
        const files = listSettings(["host", "vps", "checks", "uat", "hotfix", "telegram"], tree).map((row) => row.file.replaceAll("\\", "/"))
        for (const owner of ["infra/host/services.yaml", "infra/vps/policy.yaml", "ops/checks.yaml", "ops/uat.yaml", "ops/hotfix.yaml", ".config/telegram.yaml"]) assert.ok(files.some((file) => file.endsWith(owner)), owner)
        assert.equal(getSetting("telegram.pollSeconds", tree).source, "core")
        const written = setSetting("telegram.pollSeconds", 7, tree)
        assert.ok(written.file.startsWith(root))
        assert.equal(getSetting("telegram.pollSeconds", tree).source, "override")
        assert.equal(getSetting("telegram.pollSeconds", tree).value, 7)
    } finally {
        if (saved === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = saved
        rmSync(root, { recursive: true, force: true })
    }
})
