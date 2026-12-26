import assert from "node:assert/strict"
import { test } from "node:test"
import { definitionOf } from "../../test/jobs-declarations.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import { defineTickJob } from "./jobs.definition.ts"
import { JOB_LADDERS, pauseAfter } from "./jobs.ladders.ts"

test("a declaration cannot be changed", () => {
    assert.ok(Object.isFrozen(definitionOf("mail")))
})

test("a longest pause the database could not hold is refused with the declaration, and names the job", () => {
    const declare = (longestPauseMinutes: number): unknown => definitionOf("drive.paused", { resume: { sweep: "unlimited", longestPauseMinutes } })
    for (const minutes of [5, 30, 10_080]) assert.doesNotThrow(() => declare(minutes))
    for (const minutes of [4, 0, -30, 7.55, 10_081, Number.NaN, Number.POSITIVE_INFINITY]) {
        assert.throws(() => declare(minutes), (cause: unknown) => cause instanceof JobsError && cause.code === JOBS_ERROR_CODES.ConfigInvalid && String(cause.params.key).includes("drive.paused"), String(minutes))
    }
})

test("a tick is known by its id, which is also its once key", () => {
    const tick = defineTickJob({ name: "digest", queue: "digest" })
    assert.deepEqual([tick.ladder, tick.next, tick.effects], ["background", [], []])
    assert.equal(tick.onceKey({ tickId: "digest:1" }), "tick:digest:1")
    assert.deepEqual([{ tickId: "digest:1" }, { tickId: "" }, {}, null, "x"].map((payload) => tick.guard(payload)), [true, false, false, false, false])
})

test("the pause grows with every start, and there is none after the last", () => {
    assert.deepEqual([1, 2, 3, 4, 5].map((start) => pauseAfter(JOB_LADDERS.background, start)), [5, 10, 20, null, null])
    assert.deepEqual([0, 1, 4, 5].map((start) => pauseAfter(JOB_LADDERS.waited, start)), [60, 60, 480, null])
    assert.equal(pauseAfter({ starts: 5, pausesSeconds: [3] }, 4), 3)
    assert.equal(pauseAfter({ starts: 5, pausesSeconds: [] }, 1), 1)
})
