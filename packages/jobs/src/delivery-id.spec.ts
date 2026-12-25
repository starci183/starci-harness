import assert from "node:assert/strict"
import { test } from "node:test"
import { jobKeyOf, outboxDeliveryId, outboxDeliveryOf, resumedDeliveryId, tickDeliveryId } from "./delivery-id.ts"

const ID = "00000000-0000-4000-8000-000000000001"

test("a delivery id names its row and its resume, and both are read back", () => {
    for (const delivery of [{ id: ID, resumeCount: 0 }, { id: ID, resumeCount: 12 }]) {
        assert.deepEqual(outboxDeliveryOf(outboxDeliveryId(delivery)), delivery)
        assert.equal(jobKeyOf(outboxDeliveryId(delivery)), ID)
    }
})

test("a tick has no row, holds no colon, and keeps its key over a resume", () => {
    const tick = tickDeliveryId("repeat:sweep:1700000000000")
    assert.equal(tick, "repeat%3Asweep%3A1700000000000")
    assert.equal(outboxDeliveryOf(tick), null)
    assert.equal(jobKeyOf(resumedDeliveryId(tick, 1)), tick)
})
