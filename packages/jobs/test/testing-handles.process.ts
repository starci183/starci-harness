/** Every call of the test entry, on success and on failure, in a process that ends by itself only when no call left a handle open. */
import assert from "node:assert/strict"
import {
    addDelivery, delayedDeliveryIds, deliveryCounts, deliveryState, endDeliveryLocks, findDelivery, giveUpDelivery, loseBroker, pauseQueue,
    promoteDueDeliveries, removeDelivery, removeQueue, removeSchedule, resumeQueue, schedulesOf, setSchedule, workersOf,
} from "../src/testing/index.ts"

const port = process.argv[2] ?? ""
const broker = { redisUrl: `redis://127.0.0.1:${port}/2`, prefix: "handles" }
const nowhere = { redisUrl: "redis://127.0.0.1:1/0", prefix: "handles" }
const missing = { redisUrl: `redis://127.0.0.1:${port}/99`, prefix: "handles" }

await addDelivery(broker, "work", { id: "one", job: "probe", delayMs: 60_000 })
await delayedDeliveryIds(broker, ["work"])
await promoteDueDeliveries(broker, ["work"], { upTo: new Date(), due: ["one"] })
await deliveryState(broker, "work", "one")
await findDelivery(broker, "work", "one")
await deliveryCounts(broker, "work")
await endDeliveryLocks(broker, "work")
await giveUpDelivery(broker, "work")
await assert.rejects(giveUpDelivery(broker, "work"))
await removeDelivery(broker, "work", "one")
await pauseQueue(broker, "work")
await resumeQueue(broker, "work")
await setSchedule(broker, "work", { id: "tick", job: "probe", everyMs: 60_000 })
await schedulesOf(broker, "work")
await removeSchedule(broker, "work", "tick")
await workersOf(broker, "work")
await removeQueue(broker, "work")
await loseBroker(broker, { prefix: "handles" })
await loseBroker(broker, { database: 2 })
await assert.rejects(loseBroker(broker, { database: 0 }))
await assert.rejects(addDelivery(broker, "work", { id: "1", job: "probe" }))
await assert.rejects(addDelivery(broker, "a:b", { id: "two", job: "probe" }))
for (const bad of [nowhere, missing]) {
    await assert.rejects(delayedDeliveryIds(bad, ["work"]))
    await assert.rejects(pauseQueue(bad, "work"))
    await assert.rejects(giveUpDelivery(bad, "work"))
}
process.stdout.write("every call returned\n")
