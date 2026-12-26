import assert from "node:assert/strict"
import { test } from "node:test"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import { failureTextOf } from "./jobs.failure.ts"

test("a failure is told by its code or its message, with the detail its owner vouches for and nothing else of it", () => {
    assert.match(failureTextOf(new JobsError({ code: JOBS_ERROR_CODES.ScopeMissing })), /JOBS_SCOPE_MISSING/u)
    assert.equal(failureTextOf(new TypeError("no")), "TypeError: no")
    assert.equal(failureTextOf("text"), "unknown failure")
    assert.equal(failureTextOf(Object.assign(new Error("refused"), { failureDetail: " quota ", body: "secret" })), "Error: refused: quota")
    assert.equal(failureTextOf(Object.assign(new Error("e"), { failureDetail: "x".repeat(500) })), `Error: e: ${"x".repeat(400)}...`)
    assert.equal(failureTextOf(new Error("y".repeat(3000))).length, 2000)
})
