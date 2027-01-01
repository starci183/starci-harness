// What a child is started with: its heap cap, a test run's workers, its time budget, and the line that names the heap cap it hit.
import assert from "node:assert/strict"
import test from "node:test"
import { HFS_BUDGETS, argvOf, budgetMsOf, heapNote, nodeOptions, sideBySide, testWorkerArgs, workersOf } from "./limits.js"

const flags = ["--maxWorkers=3", "--workerIdleMemoryLimit=1536MB"]
const script = (argv: readonly string[]): readonly string[] => argvOf({ argv, workerFlags: "script" }, 3)

void test("a test row that is an npm script gets the workers after --", () => {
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
    assert.deepEqual(testWorkerArgs(["node", "vitest", "run"], 3), ["node", "vitest", "run", flags[0]])
    assert.deepEqual(testWorkerArgs(["npx", "node", "--test", "a.test.js"], 3), ["npx", "node", "--test", "--test-concurrency=3", "a.test.js"])
    assert.deepEqual(testWorkerArgs(["node", "--test", "--test-concurrency=1"], 3), ["node", "--test", "--test-concurrency=1"])
    assert.deepEqual(testWorkerArgs(["npm", "run", "x", "--", "--test"], 3), ["npm", "run", "x", "--", "--test"])
})

void test("a script is left alone unless its caller says the flags reach the runner, and a run in one process has none", () => {
    assert.deepEqual(argvOf({ argv: ["npm", "run", "test"] }, 3), ["npm", "run", "test"])
    assert.deepEqual(argvOf({ argv: ["node", "jest"], workerFlags: "none" }, 3), ["node", "jest"])
    assert.deepEqual(script(["node", "jest", "--runInBand"]), ["node", "jest", "--runInBand"])
    assert.deepEqual(argvOf({ argv: ["node", "jest"] }, undefined), ["node", "jest"])
})

void test("half of the cores run side by side, at most four and at least one; a test run has as many workers, or the fewer its caller asks for", () => {
    assert.deepEqual([1, 2, 4, 6, 8, 28].map(sideBySide), [1, 1, 2, 3, 4, 4])
    assert.equal(workersOf({ kind: "test" }, 28), 4)
    assert.equal(workersOf({ kind: "test", workers: 2 }, 28), 2)
    assert.equal(workersOf({ kind: "test", workers: 12 }, 4), 2)
    assert.equal(workersOf({ kind: "test", workers: 0 }, 4), 1)
    assert.equal(workersOf({ kind: "eslint", workers: 2 }, 28), undefined)
})

void test("a node tool has one heap cap, and one its caller or the CI step names is kept", () => {
    assert.equal(nodeOptions(""), "--max-old-space-size=12288")
    assert.equal(nodeOptions("--trace-warnings"), "--trace-warnings --max-old-space-size=12288")
    for (const named of ["--max-old-space-size=6144", "--max-old-space-size 6144 --trace-warnings"]) assert.equal(nodeOptions(named), named)
})

void test("a command that runs out of memory names the cap it hit; another failure names nothing", () => {
    assert.match(heapNote("FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory", "--max-old-space-size=6144"), /heap cap 6144 MB reached/u)
    assert.match(heapNote("ERR_WORKER_OUT_OF_MEMORY", nodeOptions("")), /heap cap 12288 MB reached/u)
    assert.equal(heapNote("Tests: 3 failed", nodeOptions("")), "")
})

void test("an install, a compiler and a linter have a time budget without work; a run that may serve has only its caller's", () => {
    assert.deepEqual((["install", "tsc", "eslint", "test", "build", "appBuild", "uat"] as const).map((kind) => budgetMsOf({ kind })), [900_000, 600_000, 600_000, undefined, undefined, undefined, undefined])
    assert.equal(budgetMsOf({ kind: "test", timeoutMs: 5 }), 5)
})

void test("what @starci/hfs takes from its environment are time budgets", () => {
    assert.deepEqual(HFS_BUDGETS, { STARCI_ESLINT_TIMEOUT_MINUTES: "10", STARCI_ESLINT_MINUTES_PER_1000_FILES: "5", STARCI_BOOT_PROOF_TIMEOUT_MS: "300000" })
})
