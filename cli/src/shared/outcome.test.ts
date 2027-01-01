import assert from "node:assert/strict"
import test from "node:test"
import { EXIT_TIMEOUT } from "./exec.js"
import { TIMED_OUT } from "./process/index.js"
import { exitCodeOf, handedOn, outcomeOf } from "./outcome.js"

void test("the exit code is the child's own; a timeout and a stop are never 0", () => {
    assert.equal(exitCodeOf({ state: "passed", exitCode: 0 }), 0)
    assert.equal(exitCodeOf({ state: "failed", exitCode: 42 }), 42)
    assert.equal(exitCodeOf({ state: "failed", exitCode: null, reason: TIMED_OUT }), EXIT_TIMEOUT)
    assert.equal(exitCodeOf({ state: "lost", exitCode: null }), 1)
    assert.equal(exitCodeOf({ state: "failed", exitCode: 0, reason: "output past its limit" }), 1)
})

void test("the answer names the run beside the data, so a stopped or lost one is never read as failed or passed", () => {
    for (const state of ["stopped", "lost"] as const) {
        const answer = outcomeOf({ json: true }, "npm exec tsc", "tsc", { id: "a1", state, exitCode: null, stdout: "", stderr: "", reason: "why", startedAt: "s", endedAt: "e", workers: 2 })
        assert.deepEqual([answer.data.startedAt, answer.data.endedAt, answer.data.workers], ["s", "e", 2])
        assert.deepEqual(answer.run, { id: "a1", state, reason: "why" })
        assert.notEqual(answer.exitCode, 0)
    }
})

void test("the command's own --timeout comes before the step's; nothing is shown under --json", () => {
    const step = { timeoutMs: 5000, env: { A: "1" }, maxOutputBytes: 10 }
    assert.deepEqual(handedOn({ json: true, step }, undefined), { ...step, baseEnv: undefined })
    assert.equal(handedOn({ json: true, step }, "9").timeoutMs, 9000)
    assert.equal(typeof handedOn({ json: false }, undefined).onOutput, "function")
})
