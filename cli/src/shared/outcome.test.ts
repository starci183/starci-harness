import assert from "node:assert/strict"
import test from "node:test"
import { EXIT_TIMEOUT } from "./exec.js"
import { TIMED_OUT } from "./heavy/index.js"
import { EXIT_MEASURED, exitCodeOf } from "./outcome.js"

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
