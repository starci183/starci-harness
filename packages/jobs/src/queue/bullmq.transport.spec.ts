import assert from "node:assert/strict"
import { test } from "node:test"
import { RecordingFactory, RecordingHost } from "../../proof/queue-doubles.ts"
import type { RecordingWorker } from "../../proof/queue-doubles.ts"
import { BullmqTransport } from "./bullmq.transport.ts"
import type { BullmqTransportOptions } from "./bullmq.transport.ts"
import type { QueueDelivery, QueueHandling } from "./queue.contracts.ts"
import { QUEUE_ERROR_CODES, QueueError } from "./queue.errors.ts"
import { QUEUE_LOG_EVENTS } from "./queue.log-events.ts"
import type { TransportJob } from "./queue.transport.ts"

const KEPT = { attempts: 5, backoff: { type: "exponential", delay: 1000 }, removeOnComplete: { age: 3600 }, removeOnFail: { age: 86_400 } }
const job: TransportJob = { queue: "orders", jobId: "id-1", job: "ship", payload: { n: 1 }, correlationId: "req-1", workspaceId: "w", dueAt: 7 }
const refusedWith = (code: string) => (cause: unknown): boolean => cause instanceof QueueError && cause.code === code

const world = (options: Partial<BullmqTransportOptions> = {}) => {
    const host = new RecordingHost()
    const factory = new RecordingFactory()
    const transport = new BullmqTransport({ redis: { host: "redis", port: 6379, db: 2, prefix: "app" }, ...options }, factory, host)
    const working = (answer: () => Promise<QueueHandling> = () => Promise.resolve(undefined)): { readonly worker: RecordingWorker; readonly deliveries: QueueDelivery[] } => {
        const deliveries: QueueDelivery[] = []
        transport.work({ queue: "orders", handle: (delivery) => { deliveries.push(delivery); return answer() } }, 3)
        const worker = factory.workers.at(-1)
        assert.ok(worker)
        return { worker, deliveries }
    }
    return { host, factory, transport, working }
}

test("queues and workers connect to the Redis of the options, with the password only when there is one", async () => {
    const { factory, transport, working } = world({ redis: { host: "redis", port: 6379, db: 2, prefix: "app", password: { reveal: () => "p" } } })
    await transport.add(job)
    const connection = { host: "redis", port: 6379, db: 2, password: "p", maxRetriesPerRequest: null }
    assert.deepEqual(factory.queueNamed("orders").options, { prefix: "app", connection })
    assert.deepEqual(working().worker.options, { prefix: "app", connection, concurrency: 3, maxStalledCount: Number.MAX_SAFE_INTEGER })
    const open = world()
    await open.transport.add(job)
    assert.equal("password" in open.factory.queueNamed("orders").options.connection, false)
})

test("a job is added under its id and name, with the tries and the retention of its queue", async () => {
    const { factory, transport } = world({ retention: { default: { completedSeconds: 3600, failedSeconds: 86_400, doneDays: 7 }, kinds: { mail: { completedSeconds: 5, failedSeconds: 6, doneDays: 1 } } } })
    await transport.add(job)
    assert.deepEqual(factory.queueNamed("orders").added, [
        { name: "ship", data: { schema: "starci/queue", kind: "enqueued", job: "ship", payload: { n: 1 }, correlationId: "req-1", workspaceId: "w", dueAt: 7 }, options: { jobId: "id-1", ...KEPT } },
    ])
    await transport.add({ ...job, queue: "mail" })
    assert.deepEqual(factory.queueNamed("mail").added[0]?.options, { jobId: "id-1", ...KEPT, removeOnComplete: { age: 5 }, removeOnFail: { age: 6 } })
    await assert.rejects(transport.add({ ...job, correlationId: "a b" }), refusedWith(QUEUE_ERROR_CODES.CorrelationInvalid))
})

test("a job asked for again is added when the broker lost it or gave it up, and left alone when it is held or finished", async () => {
    for (const [state, holding, removed, added] of [
        ["unknown", "added", 0, 1],
        ["failed", "added", 1, 1],
        ["completed", "finished", 0, 0],
        ["active", "held", 0, 0],
        ["delayed", "held", 0, 0],
    ] as const) {
        const { factory, transport } = world()
        await transport.backlog(["orders"])
        const queue = factory.queueNamed("orders")
        if (state !== "unknown") queue.states.set("id-1", state)
        assert.equal(await transport.ensure(job), holding, state)
        assert.deepEqual([queue.removed.length, queue.added.length], [removed, added], state)
    }
})

test("jobs count as written once the append-only file of each queue took them and each is still held", async () => {
    const { factory, transport } = world()
    await transport.add(job)
    await transport.add({ ...job, jobId: "id-2" })
    await transport.add({ ...job, queue: "mail" })
    await transport.persist([{ queue: "orders", jobId: "id-1" }, { queue: "orders", jobId: "id-2" }, { queue: "mail", jobId: "id-1" }])
    assert.deepEqual(factory.queues.map((queue) => queue.commands), [[["WAITAOF", 1, 0, 5000]], [["WAITAOF", 1, 0, 5000]]])
    await assert.rejects(transport.persist([{ queue: "orders", jobId: "gone" }]), refusedWith(QUEUE_ERROR_CODES.JobLost))
    const queue = factory.queueNamed("orders")
    for (const client of [{}, { call: () => Promise.resolve([0, 0]) }, { call: () => Promise.resolve("OK") }]) {
        queue.client = client
        await assert.rejects(transport.persist([{ queue: "orders", jobId: "id-1" }]), refusedWith(QUEUE_ERROR_CODES.NotPersisted))
    }
})

test("a schedule is an interval or a cron in its time zone, and is found again by its id", async () => {
    const { factory, transport } = world()
    const interval = { queue: "orders", id: "sweep", everyMs: 5000 }
    await transport.upsertScheduler(interval)
    await transport.upsertScheduler({ queue: "orders", id: "daily", cron: "0 8 * * *", job: "digest", payload: { a: 1 }, timeZone: "Asia/Ho_Chi_Minh" })
    await transport.upsertScheduler({ queue: "orders", id: "utc", cron: "0 8 * * *" })
    const { upserts } = factory.queueNamed("orders")
    assert.deepEqual(upserts[0], { id: "sweep", repeat: { every: 5000 }, template: { name: "orders", data: { schema: "starci/queue", kind: "scheduled", job: "orders", payload: {} }, opts: KEPT } })
    assert.deepEqual(upserts[1], {
        id: "daily",
        repeat: { pattern: "0 8 * * *", tz: "Asia/Ho_Chi_Minh" },
        template: { name: "digest", data: { schema: "starci/queue", kind: "scheduled", job: "digest", payload: { a: 1 } }, opts: KEPT },
    })
    assert.deepEqual(upserts[2]?.repeat, { pattern: "0 8 * * *", tz: "UTC" })
    assert.equal(await transport.holdsScheduler(interval), true)
    assert.equal(await transport.holdsScheduler({ ...interval, id: "other" }), false)
})

test("a stored job becomes the delivery it was written as, and a tick gets its own id, request id and tickId", async () => {
    const { working } = world()
    const { worker, deliveries } = working()
    await worker.run({ id: "id-1", data: { schema: "starci/queue", kind: "enqueued", job: "ship", payload: { n: 1 }, correlationId: "req-1", workspaceId: "w", dueAt: 7 } })
    await worker.run({ id: "id-2", data: { schema: "starci/queue", kind: "enqueued", job: "ship", payload: {}, correlationId: "req-1", workspaceId: null } })
    const tick = { schema: "starci/queue", kind: "scheduled", job: "sweep" }
    await worker.run({ id: "repeat:sweep:1", data: { ...tick, payload: { a: 1 } } })
    await worker.run({ id: "repeat:sweep:1", data: { ...tick, payload: { tickId: "own" } } })
    await worker.run({ data: { ...tick, payload: {} } })
    const { id, job: name, workspaceId, payload, dueAt } = deliveries[0] ?? {}
    assert.deepEqual({ id, name, workspaceId, payload, dueAt }, { id: "id-1", name: "ship", workspaceId: "w", payload: { n: 1 }, dueAt: 7 })
    assert.deepEqual([deliveries[1]?.workspaceId, deliveries[1]?.dueAt], [null, null])
    assert.deepEqual(deliveries[2], { id: "repeat%3Asweep%3A1", queue: "orders", job: "sweep", workspaceId: null, dueAt: null, correlationId: "repeat:sweep:1", payload: { tickId: "repeat:sweep:1", a: 1 } })
    assert.deepEqual(deliveries[3]?.payload, { tickId: "own" })
    assert.match(deliveries[4]?.correlationId ?? "", /^[0-9a-f-]{36}$/u)
})

test("what is no envelope of the package never reaches a handler", async () => {
    const { working } = world()
    const { worker, deliveries } = working()
    const good = { schema: "starci/queue", kind: "enqueued", job: "ship", payload: {}, correlationId: "req-1" }
    for (const data of [null, "x", { ...good, schema: "other" }, { ...good, payload: 1 }, { ...good, job: "" }, { ...good, job: 1 }, { ...good, kind: "other" }, { ...good, correlationId: "a b" }])
        await assert.rejects(worker.run({ id: "id-1", data }), refusedWith(QUEUE_ERROR_CODES.MalformedMessage))
    assert.deepEqual(deliveries, [])
})

test("a deferral goes to the worker and to the log, and the errors of the clients go to the log", async () => {
    const { host, factory, transport, working } = world()
    const { worker } = working(() => Promise.resolve({ afterMs: 250, reason: "slot" }))
    assert.deepEqual(await worker.run({ id: "id-1", data: { schema: "starci/queue", kind: "enqueued", job: "ship", payload: {}, correlationId: "r" } }), { afterMs: 250, reason: "slot" })
    await transport.add(job)
    for (const listener of [...worker.errors, ...factory.queueNamed("orders").errors]) listener(new Error("down"))
    assert.deepEqual(host.lines, [
        { level: "info", event: QUEUE_LOG_EVENTS.Deferred, fields: { queue: "orders", jobId: "id-1", reason: "slot", afterMs: 250 } },
        { level: "error", event: QUEUE_LOG_EVENTS.WorkerFailed, fields: { queue: "orders" } },
        { level: "error", event: QUEUE_LOG_EVENTS.QueueFailed, fields: { queue: "orders" } },
    ])
})

test("the backlog counts what waits and what is delayed", async () => {
    const { factory, transport } = world()
    assert.deepEqual(await transport.backlog(["orders"]), [{ queue: "orders", count: 3 }])
    factory.queueNamed("orders").counts = {}
    assert.deepEqual(await transport.backlog(["orders"]), [{ queue: "orders", count: 0 }])
})

test("a stop waits for the running jobs, but no longer than its limit, and closes the workers before the queues", async () => {
    const { host, factory, transport, working } = world()
    await transport.drain()
    assert.equal(host.waits.length, 0, "a process without a worker waits for nothing")
    const { worker } = working()
    await transport.drain()
    assert.deepEqual([host.waits[0]?.delayMs, host.waits[0]?.cancelled], [5000, true])
    worker.paused = () => new Promise(() => undefined)
    const late = transport.drain()
    host.waits[1]?.callback()
    await late
    await transport.add(job)
    await transport.close()
    assert.deepEqual(factory.closed, ["worker orders true", "queue orders"])
})
