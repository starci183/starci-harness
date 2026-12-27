import assert from "node:assert/strict"
import { test } from "node:test"
import { classifyFailure } from "@starci/nest-kit"
import { DomainError } from "@starci/common"
import { JobNotNow } from "./not-now.ts"

test("the wait is at least a second and at most an hour, and the reason is short", () => {
    const waitOf = (afterMs: number): number => new JobNotNow({ afterMs, reason: "full" }).afterMs
    assert.deepEqual([0, -5, Number.NaN, 1500.4, 7_200_000, Number.POSITIVE_INFINITY].map(waitOf), [1000, 1000, 1000, 1500, 3_600_000, 3_600_000])
    assert.equal(new JobNotNow({ afterMs: 1, reason: ` ${"x".repeat(300)}` }).reason.length, 200)
})

test("where nobody can put a job back it is a failure that passes", () => {
    assert.equal(classifyFailure(new JobNotNow({ afterMs: 1000, reason: "full" }), DomainError), "transient")
})
