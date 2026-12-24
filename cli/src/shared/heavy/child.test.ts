// What a heavy child is started with: its heap cap, a test run's workers and the cap of each, and the line that names the cap it hit.
import assert from "node:assert/strict"
import test from "node:test"
import { hfsLimitsEnv, oomNote, sizedArgv, testRunEnv, testWorkerArgs, withHeap } from "./child.js"
import { heavyWeight, heapFor, machineWorkers, plannedMb, smokeFreeMb, testRunSizing, testWorkerCap } from "./rules.js"
import { rulesOf } from "./virtual-host-fixture.js"

const rules = rulesOf({ testWorkers: "50%" })
const sizing = testRunSizing(rules, 12)
const flags = [`--maxWorkers=${String(sizing.workers)}`, `--workerIdleMemoryLimit=${String(sizing.workerMb)}MB`]
const script = (argv: readonly string[]): readonly string[] => sizedArgv({ argv, workerFlags: "script" }, sizing)

void test("a test row that is an npm script gets the workers and the worker heap after --", () => {
    assert.deepEqual(script(["npm", "run", "test:integration"]), ["npm", "run", "test:integration", "--", ...flags])
    assert.deepEqual(script(["cmd.exe", "/d", "/s", "/c", "npm", "run", "test:e2e"]), ["cmd.exe", "/d", "/s", "/c", "npm", "run", "test:e2e", "--", ...flags])
})

void test("a script that already passes -- or the flags keeps what it set", () => {
    assert.deepEqual(script(["npm", "run", "test", "--", "--ci"]), ["npm", "run", "test", "--", "--ci", ...flags])
    assert.deepEqual(script(["npm", "run", "test", "--", "--maxWorkers=2"]), ["npm", "run", "test", "--", "--maxWorkers=2", flags[1]])
})

void test("a jest argv gets the same flags without --, and an unrelated argv is returned as it is", () => {
    assert.deepEqual(script(["node", "jest", "--coverage"]), ["node", "jest", "--coverage", ...flags])
    assert.deepEqual(script(["docker", "compose", "up"]), ["docker", "compose", "up"])
    assert.deepEqual(testWorkerArgs(["node", "vitest", "run"], sizing), ["node", "vitest", "run", flags[0]])
    assert.deepEqual(testWorkerArgs(["npx", "node", "--test", "a.test.js"], sizing), ["npx", "node", "--test", `--test-concurrency=${String(sizing.workers)}`, "a.test.js"])
    assert.deepEqual(testWorkerArgs(["node", "--test", "--test-concurrency=1"], sizing), ["node", "--test", "--test-concurrency=1"])
    assert.deepEqual(testWorkerArgs(["npm", "run", "x", "--", "--test"], sizing), ["npm", "run", "x", "--", "--test"])
})

void test("a script is left alone unless its caller says the flags reach the runner, and a run in one process has none", () => {
    assert.deepEqual(sizedArgv({ argv: ["npm", "run", "test"] }, sizing), ["npm", "run", "test"])
    assert.deepEqual(sizedArgv({ argv: ["node", "jest"], workerFlags: "none" }, sizing), ["node", "jest"])
    assert.deepEqual(script(["node", "jest", "--runInBand"]), ["node", "jest", "--runInBand"])
    assert.deepEqual(sizedArgv({ argv: ["node", "jest"] }, undefined), ["node", "jest"])
})

void test("a test run's parent has its own heap and hands each worker the worker's cap", () => {
    const env = testRunEnv(sizing, "--trace-warnings --max-old-space-size=99", "/preload.cjs")
    assert.equal(env.NODE_OPTIONS, `--trace-warnings --max-old-space-size=${String(sizing.parentMb)} --require=/preload.cjs`)
    assert.equal(env.STARCI_WORKER_HEAP_MB, String(sizing.workerMb))
    assert.equal(env.STARCI_TEST_WORKERS, String(sizing.workers))
    assert.equal(withHeap("", 8192), "--max-old-space-size=8192")
})

void test("the workers are the least of the configured count, the caller's, the cores less one and what the pool holds, at least one", () => {
    assert.equal(testWorkerCap({ testWorkers: "8" }, 28), 8)
    assert.equal(testWorkerCap({ testWorkers: "100%" }, 4), 3)
    assert.equal(testRunSizing(rules, 28, 3).workers, 3)
    assert.equal(testRunSizing(rules, 2, 0).workers, 1)
    assert.equal(machineWorkers(rules, 48 * 1024), Math.floor((48 * 1024 / 1.2 - 2048) / 1536))
    assert.equal(machineWorkers(rules, 2048), 1)
    assert.equal(machineWorkers(rules, 48 * 1024, 2), 2)
})

void test("what nothing measured is planned at its kind's cap, a test run at its parent and workers, a word of another copy at 1", () => {
    assert.equal(plannedMb(rules, "tsc"), 8192)
    assert.equal(heapFor(rules, "install"), 3072)
    assert.equal(plannedMb(rules, "test", 12, 2), 2048 + 2 * 1536)
    assert.equal(heavyWeight(rules, "codegen-of-another-copy"), 1)
})

void test("a machine too small to ever have the smoke's free memory smokes at a quarter of its own", () => {
    assert.equal(smokeFreeMb(rules, 64 * 1024), 8192)
    assert.equal(smokeFreeMb(rules, 16 * 1024), 4096)
})

void test("a command that runs out of memory names the cap it hit and the RAM free at its start; another failure names nothing", () => {
    assert.match(oomNote("FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory", { heapMb: 8192, test: undefined }, 20_000), /heap cap 8192 MB reached; free RAM was 20000 MB/u)
    assert.match(oomNote("ERR_WORKER_OUT_OF_MEMORY", { heapMb: 2048, test: sizing }, 20_000), /workers 1536 MB each/u)
    assert.equal(oomNote("Tests: 3 failed", { heapMb: 8192, test: undefined }, 20_000), "")
})

void test("what @starci/hfs takes from its environment are process limits, and no number of the host's memory", () => {
    assert.deepEqual(Object.keys(hfsLimitsEnv(rules)).toSorted((left, right) => left.localeCompare(right)), ["STARCI_BOOT_PROOF_TIMEOUT_MS", "STARCI_ESLINT_HEAP_MB", "STARCI_ESLINT_MINUTES_PER_1000_FILES", "STARCI_ESLINT_TIMEOUT_MINUTES"])
})
