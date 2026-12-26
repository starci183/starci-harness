import assert from "node:assert/strict"
import { test } from "node:test"
import { jobKeyOf, outboxDeliveryId, outboxDeliveryOf, resumeCountOf, resumedDeliveryId, tickDeliveryId, tickOf } from "./delivery-id.ts"

const ID = "00000000-0000-4000-8000-000000000001"

test("a delivery id names its row and its resume, and both are read back", () => {
    for (const delivery of [{ id: ID, resumeCount: 0 }, { id: ID, resumeCount: 12 }]) {
        assert.deepEqual(outboxDeliveryOf(outboxDeliveryId(delivery)), delivery)
        assert.equal(jobKeyOf(outboxDeliveryId(delivery)), ID)
        assert.equal(resumeCountOf(outboxDeliveryId(delivery)), delivery.resumeCount)
    }
})

test("a tick has no row, holds no colon, and keeps its key over a resume", () => {
    const tick = tickDeliveryId("repeat:sweep:1700000000000")
    assert.equal(tick, "repeat%3Asweep%3A1700000000000")
    assert.equal(outboxDeliveryOf(tick), null)
    assert.equal(jobKeyOf(resumedDeliveryId(tick, 1)), tick)
    assert.deepEqual([resumeCountOf(tick), resumeCountOf(resumedDeliveryId(tick, 1))], [0, 1])
})

test("a tick names its schedule and its instant; a row, a resumed tick and a job that only looks like one do not", () => {
    const tick = tickDeliveryId("repeat:parked-jobs:sweep:1700000000000")
    assert.deepEqual(tickOf(tick), { schedulerId: "parked-jobs:sweep", dueAt: 1700000000000 })
    for (const id of [ID, resumedDeliveryId(tick, 1), "repeat%3Asweep"]) assert.equal(tickOf(id), null, id)
})
