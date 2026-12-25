import assert from "node:assert/strict"
import { test } from "node:test"
import { RecordingDatabase, RecordingHost, RecordingTransport } from "../../proof/queue-doubles.ts"
import type { QueueDelivery, QueueHandler, QueueHandling } from "./queue.contracts.ts"
import { QUEUE_LOG_EVENTS } from "./queue.log-events.ts"
import { QueueWorkers } from "./queue.workers.ts"
import type { QueueWorkersOptions } from "./queue.workers.ts"

const ID = "00000000-0000-4000-8000-000000000001"
const every = (id: string, queue: string) => ({ id, queue, everyMs: 1000 })
const delivery = (id: string, queue = "orders"): QueueDelivery => ({ id, queue, job: queue, workspaceId: null, correlationId: "req-1", payload: {}, dueAt: null })
const handler = (queue: string, handle: () => Promise<QueueHandling> = () => Promise.resolve(undefined)): QueueHandler => ({ queue, handle })

const world = (options: Partial<QueueWorkersOptions> = {}, answers: Readonly<Record<string, () => unknown[]>> = {}) => {
    const host = new RecordingHost()
    const database = new RecordingDatabase(answers)
    const transport = new RecordingTransport()
    const workers = new QueueWorkers({ schema: "app_jobs", concurrency: 5, schedulers: [], ...options }, database.manager, transport, host)
    const running = async (handle: () => Promise<QueueHandling>): Promise<QueueHandler> => {
        workers.add(handler("orders", handle))
        await workers.onApplicationBootstrap()
        const [started] = transport.workers
        assert.ok(started)
        return started.handler
    }
    return { host, database, transport, workers, running }
}

test("one worker a queue starts with the app, with its own concurrency, the last handler, the schedules and the backlog", async () => {
    const { host, transport, workers } = world({ concurrencyByQueue: { mail: 2 }, schedulers: [every("a", "orders")] })
    let ran = ""
    workers.add(handler("orders", () => { ran = "first"; return Promise.resolve(undefined) }))
    workers.add(handler("orders", () => { ran = "last"; return Promise.resolve(undefined) }))
    workers.add(handler("mail"))
    workers.addScheduler(every("b", "mail"))
    assert.equal(transport.workers.length, 0, "nothing starts before the app does")
    await workers.onApplicationBootstrap()
    assert.deepEqual(transport.workers.map((worker) => [worker.handler.queue, worker.concurrency]), [["orders", 5], ["mail", 2]])
    await transport.workers[0]?.handler.handle(delivery(ID))
    assert.equal(ran, "last")
    assert.deepEqual([...transport.schedulers.keys()], ["a", "b"])
    assert.deepEqual(await host.backlogs[0]?.(), [{ queue: "orders", count: 3 }, { queue: "mail", count: 3 }])
})

test("a process works and schedules only the queues that are its own", async () => {
    for (const [options, expected] of [[{ onlyQueues: ["mail"] }, ["mail"]], [{ skipQueues: ["mail"] }, ["orders"]]] as const) {
        const { transport, workers } = world({ ...options, schedulers: [every("orders", "orders"), every("mail", "mail")] })
        workers.add(handler("orders"))
        workers.add(handler("mail"))
        await workers.onApplicationBootstrap()
        assert.deepEqual(transport.workers.map((worker) => worker.handler.queue), expected)
        assert.deepEqual([...transport.schedulers.keys()], expected)
    }
})

test("the row ends when the handler returns, under the resume of the delivery and inside its request id", async () => {
    const { host, database, running } = world()
    const worker = await running(() => Promise.resolve(undefined))
    assert.equal(await worker.handle(delivery(`${ID}.r2`)), undefined)
    assert.deepEqual(database.argsOf("queue_end"), [[ID, 2, host.at]])
    assert.deepEqual(host.scopes, ["req-1"])
})

test("the row stays open when the handler throws or hands the delivery back, and a tick has none", async () => {
    const answers: (() => Promise<QueueHandling>)[] = [
        () => Promise.reject(new Error("boom")),
        () => Promise.resolve({ afterMs: 5, reason: "slot" }),
        () => Promise.resolve(undefined),
    ]
    const { database, running } = world()
    const worker = await running(() => answers.shift()?.() ?? Promise.resolve(undefined))
    await assert.rejects(worker.handle(delivery(ID)), /boom/u)
    assert.deepEqual(await worker.handle(delivery(ID)), { afterMs: 5, reason: "slot" })
    await worker.handle(delivery("repeat%3Asweep%3A1"))
    assert.deepEqual(database.argsOf("queue_end"), [])
})

test("a job whose end could not be written does not run again", async () => {
    const { host, running } = world({}, { queue_end: () => { throw new Error("no database") } })
    const worker = await running(() => Promise.resolve(undefined))
    assert.equal(await worker.handle(delivery(ID)), undefined)
    assert.deepEqual(host.lines, [{ level: "error", event: QUEUE_LOG_EVENTS.EndNotRecorded, fields: { queue: "orders", jobId: ID } }])
})

test("the app starts without a schedule it could not register, and gets it back with one the broker lost", async () => {
    const { host, transport, workers } = world({ schedulers: [every("a", "orders"), every("b", "orders")] })
    await workers.keepSchedulers()
    assert.deepEqual([...transport.schedulers.keys()], [], "nothing is kept before the start")
    transport.failScheduler = true
    await workers.onApplicationBootstrap()
    assert.deepEqual(host.lines.map((line) => line.event), [QUEUE_LOG_EVENTS.SchedulerFailed, QUEUE_LOG_EVENTS.SchedulerFailed])
    transport.failScheduler = false
    await workers.keepSchedulers()
    assert.deepEqual([...transport.schedulers.keys()], ["a", "b"])
    transport.schedulers.delete("b")
    host.lines.length = 0
    await workers.keepSchedulers()
    assert.deepEqual(host.lines, [{ level: "warn", event: QUEUE_LOG_EVENTS.SchedulerRestored, fields: { scheduler: "b" } }])
})

test("a tick is handed back under its new id and written down, and a stopping process drains and keeps no schedule", async () => {
    const { host, transport, workers } = world({ schedulers: [every("a", "orders")] })
    await workers.redeliver({ queue: "orders", job: "orders", deliveryId: "tick.r1", payload: {}, correlationId: "req-1", workspaceId: null })
    assert.deepEqual(transport.steps, ["add tick.r1", "persist tick.r1"])
    assert.equal(transport.added[0]?.dueAt, host.at.getTime())
    await workers.onApplicationBootstrap()
    await workers.beforeApplicationShutdown()
    assert.equal(transport.steps.at(-1), "drain")
    transport.schedulers.clear()
    await workers.keepSchedulers()
    assert.equal(transport.schedulers.size, 0)
})
