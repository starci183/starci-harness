// The one private file of heavy work, beside the files older CLI copies of the same installation still read.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { connectHeavy, heavyRules } from "../../shared/heavy/host.js"
import { heavyDefaults } from "../../shared/heavy/rules.js"
import { readHeavyRules } from "../../core/config/runtime-config.js"

const root = mkdtempSync(join(tmpdir(), "heavy-config-"))
const config = join(root, ".config")
mkdirSync(join(config, "formula"), { recursive: true })
process.env.STARCI_LOCAL_ROOT = root
test.after(() => {
    rmSync(root, { recursive: true, force: true })
})
const none = () => ({ source: "none" })

void test("the files of older copies are never opened: with them alone the defaults stand, however they are written", () => {
    // What this host has today, and one that no copy could read.
    writeFileSync(join(config, "resources.yaml"), "memoryLimitMb: 81920\npageBudgetMb: 32768\npageFraction: 1\nramReserveMb: 0\n")
    writeFileSync(join(config, "liveness.yaml"), "heavy: [")
    writeFileSync(join(config, "formula", "tasks.yaml"), "nestedWaitSeconds: 1800\n")
    const rules = readHeavyRules(none)
    assert.deepEqual([rules.ramLimitMb, rules.pageLimitMb, rules.testWorkers], [undefined, 0, heavyDefaults.testWorkers])
})

void test("heavy.yaml overrides the defaults by key, the machine's disk marks stand over both, and an old name is refused", () => {
    writeFileSync(join(config, "heavy.yaml"), 'ramLimitMb: 49152\npageLimitMb: 32768\ncommitFloorMb: 4096\ntestWorkers: "2"\nsmoke:\n  maxSeconds: 60\n')
    const rules = readHeavyRules(() => ({ diskFloorMb: 4096, source: "settings.yaml" }))
    assert.deepEqual([rules.ramLimitMb, rules.pageLimitMb, rules.commitFloorMb, rules.testWorkers], [49_152, 32_768, 4096, "2"])
    assert.deepEqual(rules.smoke, { ...heavyDefaults.smoke, maxSeconds: 60 })
    assert.deepEqual([rules.diskFloorMb, rules.diskFloorSource, rules.diskWarnMb], [4096, "host.diskFloorMb (settings.yaml)", heavyDefaults.diskWarnMb])
    for (const old of ["memoryLimitMb: 1", "pageBudgetMb: 1", "pageFraction: 1", "ramReserveMb: 0", "nestedWaitSeconds: 180", "probe: {}"]) {
        writeFileSync(join(config, "heavy.yaml"), old)
        assert.throws(() => readHeavyRules(none), /heavy\.yaml/u, old)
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
