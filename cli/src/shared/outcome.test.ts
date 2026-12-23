import assert from "node:assert/strict"
import test from "node:test"
import { EXIT_TIMEOUT } from "./exec.js"
import { TIMED_OUT } from "./heavy/index.js"
import { EXIT_MEASURED, exitCodeOf, handedOn, outcomeOf } from "./outcome.js"

void test("the exit code is the child's own; a timeout, a stop and a smoke are never 0", () => {
    assert.equal(exitCodeOf({ state: "passed", exitCode: 0 }), 0)
    assert.equal(exitCodeOf({ state: "failed", exitCode: 42 }), 42)
    assert.equal(exitCodeOf({ state: "failed", exitCode: null, reason: TIMED_OUT }), EXIT_TIMEOUT)
    assert.equal(exitCodeOf({ state: "lost", exitCode: null }), 1)
    assert.equal(exitCodeOf({ state: "failed", exitCode: 0, reason: "output past its limit" }), 1)
    assert.equal(exitCodeOf({ state: "measured", exitCode: 0 }, true), EXIT_MEASURED)
    assert.equal(exitCodeOf({ state: "stopped", exitCode: null }, true), EXIT_MEASURED)
    assert.equal(exitCodeOf({ state: "failed", exitCode: 2 }, true), 2)
})

void test("the answer names the run beside the data, so a measured, stopped or lost one is never read as failed or passed", () => {
    for (const state of ["measured", "stopped", "lost"] as const) {
        const answer = outcomeOf({ json: true }, "npm exec tsc", "tsc", { id: "a1", state, exitCode: null, peakMb: 5, stdout: "", stderr: "", reason: "why", startedAt: "s", endedAt: "e", workers: 2 }, state === "measured")
        assert.deepEqual([answer.data.startedAt, answer.data.endedAt, answer.data.workers], ["s", "e", 2])
        assert.deepEqual(answer.run, { id: "a1", state, reason: "why" })
        assert.notEqual(answer.exitCode, 0)
    }
})

void test("the command's own --timeout comes before the step's; nothing is shown under --json", () => {
    const step = { timeoutMs: 5000, env: { A: "1" }, maxOutputBytes: 10, priority: 2 }
    assert.deepEqual(handedOn({ json: true, step }, undefined), { ...step, baseEnv: undefined })
    assert.equal(handedOn({ json: true, step }, "9").timeoutMs, 9000)
    assert.equal(typeof handedOn({ json: false }, undefined).onOutput, "function")
})
