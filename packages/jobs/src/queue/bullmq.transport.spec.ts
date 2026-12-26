import assert from "node:assert/strict"
import { test } from "node:test"
import { setImmediate as turn } from "node:timers/promises"
import { RecordingDatabase, RecordingFactory, RecordingHost } from "../../test/queue-doubles.ts"
import type { RecordingWorker } from "../../test/queue-doubles.ts"
import { BullmqTransport } from "./bullmq.transport.ts"
import type { BullmqTransportOptions } from "./bullmq.transport.ts"
import type { QueueDelivery, QueueHandling } from "./queue.contracts.ts"
import { QUEUE_ERROR_CODES, QueueError } from "./queue.errors.ts"
import { QUEUE_LOG_EVENTS } from "./queue.log-events.ts"
import type { BullmqClient, TransportJob } from "./queue.transport.ts"

const KEPT = { attempts: 5, backoff: { type: "exponential", delay: 1000 }, removeOnComplete: { age: 3600, count: 1000 }, removeOnFail: { age: 86_400, count: 200 } }
const job: TransportJob = { queue: "orders", jobId: "id-1", job: "ship", payload: { n: 1 }, correlationId: "req-1", workspaceId: "w", dueAt: 7 }
const refusedWith = (code: string) => (cause: unknown): boolean => cause instanceof QueueError && cause.code === code

const world = (options: Partial<BullmqTransportOptions> = {}) => {
    const host = new RecordingHost()
    const factory = new RecordingFactory()
    const database = new RecordingDatabase({ "select current_database() as database": () => [{ database: "shop" }] })
    const transport = new BullmqTransport({ schema: "app_jobs", redis: { host: "redis", port: 6379, db: 2, prefix: "app" }, ...options }, database.manager, factory, host)
    const working = async (answer: () => Promise<QueueHandling> = () => Promise.resolve(undefined)): Promise<{ readonly worker: RecordingWorker; readonly deliveries: QueueDelivery[] }> => {
        const deliveries: QueueDelivery[] = []
        await transport.work({ queue: "orders", handle: (delivery) => { deliveries.push(delivery); return answer() } }, 3)
        const worker = factory.workers.at(-1)
        assert.ok(worker)
        return { worker, deliveries }
    }
    return { host, database, factory, transport, working }
}

test("queues and workers connect to the Redis of the options, with the password only when there is one", async () => {
    const { factory, transport, working } = world({ redis: { host: "redis", port: 6379, db: 2, prefix: "app", password: { reveal: () => "p" } } })
    await transport.add(job)
    const connection = { host: "redis", port: 6379, db: 2, password: "p", maxRetriesPerRequest: null }
    assert.deepEqual(factory.queueNamed("orders").options, { prefix: "app:shop:app_jobs", connection, streams: { events: { maxLen: 100 } } })
    assert.deepEqual((await working()).worker.options, { prefix: "app:shop:app_jobs", connection, concurrency: 3, maxStalledCount: Number.MAX_SAFE_INTEGER })
    const open = world()
    await open.transport.add(job)
    assert.equal("password" in open.factory.queueNamed("orders").options.connection, false)
})

test("a job is added under its id and name, with the tries and the retention of its queue", async () => {
    const { factory, transport } = world({ retention: { default: { completedSeconds: 3600, failedSeconds: 86_400, doneDays: 7 }, kinds: { mail: { completedSeconds: 5, failedSeconds: 6, completedCount: 7, failedCount: 8, doneDays: 1 } } } })
    await transport.add(job)
    assert.deepEqual(factory.queueNamed("orders").added, [
        { name: "ship", data: { schema: "starci/queue", kind: "enqueued", job: "ship", payload: { n: 1 }, correlationId: "req-1", workspaceId: "w", dueAt: 7 }, options: { jobId: "id-1", ...KEPT } },
    ])
    await transport.add({ ...job, queue: "mail" })
    assert.deepEqual(factory.queueNamed("mail").added[0]?.options, { jobId: "id-1", ...KEPT, removeOnComplete: { age: 5, count: 7 }, removeOnFail: { age: 6, count: 8 } })
    await assert.rejects(transport.add({ ...job, correlationId: "a b" }), refusedWith(QUEUE_ERROR_CODES.CorrelationInvalid))
})

test("a job asked for again is added when the broker lost it, gave it up or holds it as finished, and left alone while the broker still has it to do", async () => {
    for (const [state, holding, removed, added] of [
        ["unknown", "added", 0, 1],
        ["failed", "added", 1, 1],
        ["completed", "added", 1, 1],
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

test("jobs count as written once the append-only file took what was written before, asked on a connection no queue uses, and those Redis no longer holds are named", async () => {
    const { factory, transport } = world()
    await transport.add(job)
    await transport.add({ ...job, jobId: "id-2" })
    await transport.add({ ...job, queue: "mail" })
    assert.deepEqual(await transport.persist([]), [])
    assert.equal(factory.clients.length, 0)
    assert.deepEqual(await transport.persist([{ queue: "orders", jobId: "id-1" }, { queue: "orders", jobId: "id-2" }, { queue: "mail", jobId: "id-1" }]), [])
    const [client] = factory.clients
    assert.ok(client)
    assert.deepEqual(client.commands, [["SET", "app:shop:app_jobs:written", "1", "EX", 60], ["WAITAOF", 1, 0, 5000]])
    assert.deepEqual(factory.queues.map((queue) => queue.commands), [[], []])
    assert.deepEqual(await transport.persist([{ queue: "orders", jobId: "id-1" }, { queue: "orders", jobId: "gone" }]), [{ queue: "orders", jobId: "gone" }])
    assert.equal(factory.clients.length, 1)
    for (const answer of [[0, 0], "OK"]) {
        client.written = () => Promise.resolve(answer)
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
    const { worker, deliveries } = await working()
    await worker.run({ id: "id-1", data: { schema: "starci/queue", kind: "enqueued", job: "ship", payload: { n: 1 }, correlationId: "req-1", workspaceId: "w", dueAt: 7 } })
    await worker.run({ id: "id-2", data: { schema: "starci/queue", kind: "enqueued", job: "ship", payload: {}, correlationId: "req-1", workspaceId: null } })
    const tick = { schema: "starci/queue", kind: "scheduled", job: "sweep" }
    await worker.run({ id: "repeat:sweep:1", data: { ...tick, payload: { a: 1 } } })
    await worker.run({ id: "repeat:sweep:1", data: { ...tick, payload: { tickId: "own" } } })
    await worker.run({ data: { ...tick, payload: {} } })
    const { id, job: name, workspaceId, payload, dueAt } = deliveries[0] ?? {}
    assert.deepEqual({ id, name, workspaceId, payload, dueAt }, { id: "id-1", name: "ship", workspaceId: "w", payload: { n: 1 }, dueAt: 7 })
    assert.deepEqual([deliveries[1]?.workspaceId, deliveries[1]?.dueAt], [null, null])
    assert.deepEqual(deliveries[2], { id: "repeat%3Asweep%3A1", queue: "orders", job: "sweep", workspaceId: null, dueAt: null, registered: false, correlationId: "repeat:sweep:1", payload: { tickId: "repeat:sweep:1", a: 1 } })
    assert.deepEqual(deliveries[3]?.payload, { tickId: "own" })
    assert.match(deliveries[4]?.correlationId ?? "", /^[0-9a-f-]{36}$/u)
})

test("what is no envelope of the package never reaches a handler", async () => {
    const { working } = world()
    const { worker, deliveries } = await working()
    const good = { schema: "starci/queue", kind: "enqueued", job: "ship", payload: {}, correlationId: "req-1" }
    for (const data of [null, "x", { ...good, schema: "other" }, { ...good, payload: 1 }, { ...good, job: "" }, { ...good, job: 1 }, { ...good, kind: "other" }, { ...good, correlationId: "a b" }])
        await assert.rejects(worker.run({ id: "id-1", data }), refusedWith(QUEUE_ERROR_CODES.MalformedMessage))
    assert.deepEqual(deliveries, [])
})

test("a deferral goes to the worker and to the log, and the errors of the clients go to the log", async () => {
    const { host, factory, transport, working } = world()
    const { worker } = await working(() => Promise.resolve({ afterMs: 250, reason: "slot" }))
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

test("the next tick of a schedule is no backlog until it is due", async () => {
    const { host, factory, transport } = world()
    await transport.backlog(["orders"])
    const queue = factory.queueNamed("orders")
    const [later, due] = [host.at.getTime() + 60_000, host.at.getTime() - 1]
    for (const [counts, ticks, count] of [
        [{ waiting: 0, delayed: 1 }, [later], 0],
        [{ waiting: 0, delayed: 3 }, [later, later], 1],
        [{ waiting: 1, delayed: 1 }, [due], 2],
        [{ waiting: 0, delayed: 1 }, [due], 1],
        [{ waiting: 1, delayed: 0 }, [later], 1],
    ] as const) {
        queue.counts = counts
        queue.ticks = ticks.map((next) => ({ next }))
        assert.deepEqual(await transport.backlog(["orders"]), [{ queue: "orders", count }], JSON.stringify([counts, ticks]))
    }
})

test("a stop waits for the running jobs, but no longer than its limit, and closes the workers before the queues", async () => {
    const { host, factory, transport, working } = world()
    await transport.drain()
    assert.equal(host.waits.length, 0, "a process without a worker waits for nothing")
    const { worker } = await working()
    await transport.drain()
    assert.deepEqual([host.waits[0]?.delayMs, host.waits[0]?.cancelled], [5000, true])
    worker.paused = () => new Promise(() => undefined)
    const late = transport.drain()
    host.waits[1]?.callback()
    await late
    await transport.add(job)
    await transport.persist([{ queue: "orders", jobId: "id-1" }])
    await transport.close()
    assert.deepEqual(factory.closed, ["client cut", "worker orders true", "queue orders"])
})

test("the keys carry the database and the schema, asked for once, and again after a failure", async () => {
    let fail = true
    const database = new RecordingDatabase({ "select current_database() as database": () => { if (fail) throw new Error("away"); return [{ database: "shop" }] } })
    const factory = new RecordingFactory()
    const transport = new BullmqTransport({ schema: "core", redis: { host: "redis", port: 1, db: 0, prefix: "app" } }, database.manager, factory, new RecordingHost())
    await assert.rejects(transport.onModuleInit(), /away/u)
    fail = false
    await transport.onModuleInit()
    await transport.add(job)
    await transport.add({ ...job, queue: "mail" })
    assert.deepEqual(factory.queues.map(({ options }) => options.prefix), ["app:shop:core", "app:shop:core"])
    assert.equal(database.calls.length, 2)
})

test("a Redis that does not answer keeps nobody waiting", async () => {
    const { host, factory, transport, working } = world()
    await transport.answers()
    await transport.add(job)
    const queue = factory.queueNamed("orders")
    await transport.answers()
    assert.deepEqual(queue.commands.at(-1), ["PING"])
    queue.client = { call: () => new Promise(() => undefined) }
    queue.close = () => new Promise(() => undefined)
    const late = async (work: Promise<unknown>): Promise<void> => {
        const settled = work.then(() => undefined, (cause: unknown) => cause)
        await turn()
        host.waits.filter(({ cancelled }) => !cancelled).at(-1)?.callback()
        assert.ok(refusedWith(QUEUE_ERROR_CODES.BrokerSilent)(await settled))
    }
    await late(transport.answers())
    await transport.persist([{ queue: "orders", jobId: "id-1" }])
    const [client] = factory.clients
    assert.ok(client)
    client.written = () => new Promise(() => undefined)
    await late(transport.persist([{ queue: "orders", jobId: "id-1" }]))
    await working()
    const closing = transport.close()
    await turn()
    host.waits.at(-1)?.callback()
    await closing
    assert.deepEqual(factory.closed, ["client cut", "worker orders true", "worker orders cut", "queue orders cut"], "what did not close in time is cut off")
    assert.ok(host.waits.slice(0, 3).every(({ cancelled }) => cancelled), "an answer in time takes its timer away")
})

test("a dropped schedule is gone, and a queue is worked while somebody works it", async () => {
    const { factory, transport } = world()
    const scheduler = { queue: "orders", id: "daily", everyMs: 1000 }
    await transport.upsertScheduler(scheduler)
    assert.equal(await transport.holdsScheduler(scheduler), true)
    await transport.dropScheduler("orders", "daily")
    assert.equal(await transport.holdsScheduler(scheduler), false)
    assert.equal(await transport.isWorked("orders"), true)
    factory.queueNamed("orders").clients = () => Promise.resolve([])
    assert.equal(await transport.isWorked("orders"), false)
})

test("a Redis that refuses to say who is connected is told of once, in words, and is no answer", async () => {
    const madeUp: BullmqClient & { readonly name: string } = { name: "GCP does not support client list" }
    const refusals: (() => Promise<readonly BullmqClient[]>)[] = [
        () => Promise.reject(new Error("NOPERM User app has no permissions to run the 'client|list' command")),
        () => Promise.reject(new Error("ERR unknown subcommand 'LIST'. Try CLIENT HELP.")),
        // what BullMQ answers itself for a Redis that does not know the command
        () => Promise.resolve([madeUp]),
    ]
    for (const refusal of refusals) {
        const { host, factory, transport } = world()
        await transport.backlog(["orders"])
        factory.queueNamed("orders").clients = refusal
        assert.equal(await transport.isWorked("orders"), undefined)
        assert.equal(await transport.isWorked("orders"), undefined)
        assert.deepEqual(host.lines.map(({ level, event }) => [level, event]), [["warn", QUEUE_LOG_EVENTS.WorkersNotTold]])
        assert.match(String(host.lines[0]?.fields?.missing), /no process works/u)
    }
    const { host, factory, transport } = world()
    await transport.backlog(["orders"])
    factory.queueNamed("orders").clients = () => Promise.reject(new Error("READONLY"))
    await assert.rejects(transport.isWorked("orders"), /READONLY/u, "any other failure stays one")
    assert.deepEqual(host.lines, [])
})
