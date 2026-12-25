import assert from "node:assert/strict"
import { test } from "node:test"
import { definitionOf } from "../../proof/jobs-declarations.ts"
import { defineTickJob } from "./jobs.definition.ts"
import { JOB_LADDERS, pauseAfter } from "./jobs.ladders.ts"

test("a declaration cannot be changed", () => {
    assert.ok(Object.isFrozen(definitionOf("mail")))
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
