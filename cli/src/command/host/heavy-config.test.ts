// The one private file of heavy work.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { connectHeavy, heavyRules } from "../../shared/heavy/host.js"
import { heavyDefaults } from "../../shared/heavy/rules.js"
import { readHeavyRules } from "../../shared/config/runtime-config.js"
import { loadLaneRules } from "../../shared/config/lanes.js"

const root = mkdtempSync(join(tmpdir(), "heavy-config-"))
const config = join(root, ".config")
mkdirSync(join(config, "formula"), { recursive: true })
process.env.STARCI_LOCAL_ROOT = root
test.after(() => {
    rmSync(root, { recursive: true, force: true })
})
const none = () => ({ source: "none" })

void test("no other file states a rule of heavy work: beside them the defaults stand, however they are written", () => {
    writeFileSync(join(config, "resources.yaml"), "memoryLimitMb: 81920\npageBudgetMb: 32768\npageFraction: 1\nramReserveMb: 0\n")
    writeFileSync(join(config, "liveness.yaml"), "heavy: [")
    writeFileSync(join(config, "formula", "tasks.yaml"), "nestedWaitSeconds: 1800\n")
    const rules = readHeavyRules(none)
    assert.deepEqual([rules.ramLimitMb, rules.pageLimitMb, rules.testWorkers], [undefined, 0, heavyDefaults.testWorkers])
})

void test("heavy.yaml overrides the defaults by key, the machine's disk marks stand over both, and an unknown key is refused by its name", () => {
    writeFileSync(join(config, "heavy.yaml"), 'ramLimitMb: 49152\npageLimitMb: 32768\ncommitFloorMb: 4096\ntestWorkers: "2"\nsmoke:\n  maxSeconds: 60\n')
    const rules = readHeavyRules(() => ({ diskFloorMb: 4096, source: "settings.yaml" }))
    assert.deepEqual([rules.ramLimitMb, rules.pageLimitMb, rules.commitFloorMb, rules.testWorkers], [49_152, 32_768, 4096, "2"])
    assert.deepEqual(rules.smoke, { ...heavyDefaults.smoke, maxSeconds: 60 })
    assert.deepEqual([rules.diskFloorMb, rules.diskFloorSource, rules.diskWarnMb], [4096, "host.diskFloorMb (settings.yaml)", heavyDefaults.diskWarnMb])
    writeFileSync(join(config, "heavy.yaml"), "unknownKey: 1")
    assert.throws(() => readHeavyRules(none), /heavy\.yaml[^]*unknownKey/u)
})

void test("lanes.yaml says where the lanes lie, a number of seats in it is refused by its name", () => {
    assert.equal(loadLaneRules().root, null)
    const file = join(config, "lanes.yaml")
    writeFileSync(file, "kinds:\n  gate:\n    count: 3\n")
    assert.throws(() => loadLaneRules(), /lanes\.yaml[^]*kinds/u)
    writeFileSync(file, "root: /lanes\n")
    assert.equal(loadLaneRules().root, "/lanes")
    rmSync(file)
})

void test("sampleSeconds is 5 without a file and without the key, what the file says else, and a bad value is refused by its name", () => {
    const file = join(config, "heavy.yaml")
    rmSync(file, { force: true })
    assert.equal(readHeavyRules(none).sampleSeconds, 5, "no file")
    writeFileSync(file, "ramLimitMb: 49152\n")
    assert.equal(readHeavyRules(none).sampleSeconds, 5)
    writeFileSync(file, "sampleSeconds: 12\n")
    assert.equal(readHeavyRules(none).sampleSeconds, 12)
    for (const bad of ["sampleSeconds: 0", "sampleSeconds: 2.5", "sampleSeconds: -1", "sampleSeconds: often", "unknownKey: 250"]) {
        writeFileSync(file, bad)
        assert.throws(() => readHeavyRules(none), new RegExp(`heavy\\.yaml is invalid:[^]*${bad.split(":")[0] ?? ""}`, "u"), bad)
    }
})

void test("a command that waits keeps the last good rules while the file is broken, and takes the new ones once it is whole", () => {
    connectHeavy({ rules: () => readHeavyRules() })
    writeFileSync(join(config, "heavy.yaml"), "ramLimitMb: 1000\n")
    assert.equal(heavyRules().ramLimitMb, 1000)
    writeFileSync(join(config, "heavy.yaml"), "ramLimitMb: [")
    assert.equal(heavyRules().ramLimitMb, 1000)
    writeFileSync(join(config, "heavy.yaml"), "ramLimitMb: 2000\n")
    assert.equal(heavyRules().ramLimitMb, 2000)
})
