import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { setSetting } from "./config-settings.js"
import { readHeavyRules } from "../../shared/config/runtime-config.js"
import { loadLaneRules } from "../../shared/config/lanes.js"
import { locateInfra } from "../../shared/config/infra.js"
import { loadTelegram } from "../../shared/integration/telegram.js"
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
        assert.equal(loadLaneRules().reap?.graceMinutes, 10)
        assert.ok(!existsSync(join(root, ".config")))
        const written = setSetting("heavy.pageLimitMb", 2, tree)
        assert.ok(written.file.startsWith(root))
        assert.equal(readFileSync(written.file, "utf8").trim(), "pageLimitMb: 2")
        assert.throws(() => setSetting("heavy.pageLimitMb", -1, tree), /refused/u)
        assert.equal(readHeavyRules().pageLimitMb, 2)
        setSetting("heavy.smoke.maxSeconds", 60, tree)
        assert.deepEqual(readHeavyRules().smoke, { ...initial.smoke, maxSeconds: 60 }, "a private field keeps the rest of its block")
        assert.throws(() => setSetting("heavy.smoke.kinds", ["install"], tree), /refused/u, "a stopped install leaves work behind")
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

void test("a setting of a file of the tree or of telegram.yaml goes to the file that owns it", () => {
    const root = mkdtempSync(join(tmpdir(), "tree-settings-"))
    const saved = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = root
    try {
        const tree = dirname(locateInfra())
        for (const [name, owner] of [["host", "infra/host/services.yaml"], ["vps", "infra/vps/policy.yaml"], ["uat", "contexts/lane/data/uat.yaml"], ["hotfix", "contexts/lane/data/hotfix.yaml"]] as const) {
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
