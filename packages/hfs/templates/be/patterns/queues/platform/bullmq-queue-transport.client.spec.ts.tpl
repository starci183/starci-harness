import { brokerRetention } from "./retention.policy"
import { Test } from "@nestjs/testing"
import { fakeIds, mock } from "@starci/jest-preset"
import { Secret } from "@modules/platform/config"
import { LOGGER } from "@modules/platform/logging"
import type { Logger } from "@modules/platform/logging"
import { IDS } from "@modules/platform/ids"
import { QueueError, QueueErrorCode } from "./errors/queue.error"
import { BullmqQueueTransportClient } from "./bullmq-queue-transport.client"
import { BULLMQ_JOB_SCHEMA } from "./queue.contracts"
import type { QueueHandler } from "./queue.contracts"
import { QUEUE_FACTORY, QUEUE_OPTIONS } from "./queue.decorators"
import { QueueLogEvent } from "./queue.log-events"
import type { QueueOptions } from "./queue.options"
import { ATTEMPTS, BACKOFF_MS, MAX_STALLED } from "./queue.policy"
import type { BullmqCommands, BullmqJob, BullmqQueue, BullmqWorker, QueueFactory } from "./queue-transport.port"

const MINTED_ID = "00000000-0000-4000-8000-000000000001"

const options: QueueOptions = {
    schema: "public",
    redisHost: "redis.test",
    redisPort: 6380,
    redisDb: 7,
    prefix: "spec.",
    relayIntervalMs: 100,
    relayBatch: 50,
    concurrency: 4,
    connections: [],
    schedulers: [],
}

/** What BullMQ itself refuses as a custom id (`Job.validateOptions`): a whole number, and a colon unless it splits the id into three. */
const refusedId = (id: string | undefined): boolean => id !== undefined && (String(Number.parseInt(id, 10)) === id || (id.includes(":") && id.split(":").length !== 3))

const build = async (redisPassword?: Secret) => {
    const commands = mock<BullmqCommands>()
    const queue = mock<BullmqQueue>()
    queue.getBackend.mockReturnValue({ client: Promise.resolve(commands) })
    queue.add.mockImplementation((_name, _data, added) => (refusedId(added.jobId) ? Promise.reject(new Error("Custom Id cannot contain :")) : Promise.resolve(undefined)))
    const worker = mock<BullmqWorker>()
    const factory = mock<QueueFactory>()
    const ids = fakeIds()
    const logger = mock<Logger>()
    factory.queue.mockReturnValue(queue)
    factory.worker.mockReturnValue(worker)
    const moduleRef = await Test.createTestingModule({
        providers: [
            BullmqQueueTransportClient,
            { provide: QUEUE_OPTIONS, useValue: { ...options, redisPassword } },
            { provide: QUEUE_FACTORY, useValue: factory },
            { provide: IDS, useValue: ids },
            { provide: LOGGER, useValue: logger },
        ],
    }).compile()
    return { client: moduleRef.get(BullmqQueueTransportClient), queue, worker, factory, logger, ids, commands }
}

describe("BullmqQueueTransportClient connection", () => {
    it("authenticates with the password of the declared Redis read from its sealed secret", async () => {
        const { client, factory } = await build(new Secret("redis-secret"))

        await client.add("orders", "outbox-1", {}, "request-1")

        expect(factory.queue).toHaveBeenCalledWith("orders", {
            prefix: "spec.",
            connection: { host: "redis.test", port: 6380, db: 7, password: "redis-secret", maxRetriesPerRequest: null },
        })
    })
})

describe("BullmqQueueTransportClient jobs and schedulers", () => {
    it("adds idempotent jobs with the queue retry and retention policy", async () => {
        const { client, queue, factory } = await build()
        const payload = { orderId: "order-1" }

        await client.add("orders", "outbox-1", payload, "request-1")
        await client.add("orders", "outbox-2", payload, "request-2")

        expect(factory.queue).toHaveBeenCalledTimes(1)
        expect(factory.queue).toHaveBeenCalledWith("orders", {
            prefix: "spec.",
            connection: { host: "redis.test", port: 6380, db: 7, maxRetriesPerRequest: null },
        })
        expect(queue.add).toHaveBeenNthCalledWith(
            1,
            "orders",
            { schema: BULLMQ_JOB_SCHEMA, kind: "enqueued", payload, correlationId: "request-1" },
            {
                jobId: "outbox-1",
                attempts: ATTEMPTS,
                backoff: { type: "exponential", delay: BACKOFF_MS },
                ...brokerRetention("orders"),
            },
        )
    })

    it("keeps the job id of an outbox row whatever correlation id it carries", async () => {
        const { client, queue } = await build()

        await client.add("orders", "outbox-1", {}, "request-1")
        await client.add("orders", "outbox-1", {}, "request-2")

        expect(queue.add.mock.calls.map(([, , options]) => options.jobId)).toEqual(["outbox-1", "outbox-1"])
    })

    it("hands over a resumed job and a resumed tick under ids BullMQ takes", async () => {
        const { client, queue, factory } = await build()
        const handler = mock<QueueHandler>({ queue: "orders" })
        handler.handle.mockResolvedValue(undefined)
        await client.work(handler, 1)
        const data = { schema: BULLMQ_JOB_SCHEMA, kind: "scheduled", payload: {} }
        await factory.worker.mock.calls[0]?.[1]({ id: "repeat:sweep:1770091506000", data })
        const tick = handler.handle.mock.calls[0]?.[0].id ?? ""

        await client.add("orders", "outbox-1.r1", {}, "request-1")
        await client.add("orders", `${tick}.r1`, {}, "request-1")

        expect(queue.add.mock.calls.map(([, , added]) => added.jobId)).toEqual(["outbox-1.r1", "repeat%3Asweep%3A1770091506000.r1"])
    })

    it("rejects unsafe correlation before writing a new job", async () => {
        const { client, factory } = await build()

        await expect(client.add("orders", "outbox-1", {}, "unsafe\nrequest")).rejects.toMatchObject({
            code: QueueErrorCode.CorrelationInvalid,
        })
        expect(factory.queue).not.toHaveBeenCalled()
    })

    it("upserts schedulers with their payload or an empty payload", async () => {
        const { client, queue } = await build()

        await client.upsertScheduler({ queue: "billing", id: "settlement", everyMs: 60_000, payload: { shard: 2 } })
        await client.upsertScheduler({ queue: "billing", id: "cleanup", everyMs: 120_000 })

        expect(queue.upsertJobScheduler).toHaveBeenNthCalledWith(
            1,
            "settlement",
            { every: 60_000 },
            {
                name: "billing",
                data: { schema: BULLMQ_JOB_SCHEMA, kind: "scheduled", payload: { shard: 2 } },
                opts: { attempts: ATTEMPTS, ...brokerRetention("billing") },
            },
        )
        expect(queue.upsertJobScheduler).toHaveBeenNthCalledWith(
            2,
            "cleanup",
            { every: 120_000 },
            {
                name: "billing",
                data: { schema: BULLMQ_JOB_SCHEMA, kind: "scheduled", payload: {} },
                opts: { attempts: ATTEMPTS, ...brokerRetention("billing") },
            },
        )
    })

    it("upserts cron schedulers with pattern and UTC time zone by default", async () => {
        const { client, queue } = await build()

        await client.upsertScheduler({ queue: "billing", id: "nightly", cron: "0 2 * * *", payload: { mode: "full" } })
        await client.upsertScheduler({ queue: "billing", id: "sweep", cron: "*/15 * * * *", tz: "UTC" })

        expect(queue.upsertJobScheduler).toHaveBeenNthCalledWith(
            1,
            "nightly",
            { pattern: "0 2 * * *", tz: "UTC" },
            {
                name: "billing",
                data: { schema: BULLMQ_JOB_SCHEMA, kind: "scheduled", payload: { mode: "full" } },
                opts: { attempts: ATTEMPTS, ...brokerRetention("billing") },
            },
        )
        expect(queue.upsertJobScheduler).toHaveBeenNthCalledWith(
            2,
            "sweep",
            { pattern: "*/15 * * * *", tz: "UTC" },
            {
                name: "billing",
                data: { schema: BULLMQ_JOB_SCHEMA, kind: "scheduled", payload: {} },
                opts: { attempts: ATTEMPTS, ...brokerRetention("billing") },
            },
        )
    })
})

describe("BullmqQueueTransportClient a job asked for again", () => {
    const ask = (client: BullmqQueueTransportClient) => client.ensure("orders", "outbox-1", { orderId: "order-1" }, "request-1")

    it.each(["waiting", "delayed", "active", "prioritized", "waiting-children"])("leaves a job the broker still holds as %s alone", async (state) => {
        const { client, queue } = await build()
        queue.getJobState.mockResolvedValue(state)

        await expect(ask(client)).resolves.toBe("held")

        expect(queue.remove).not.toHaveBeenCalled()
        expect(queue.add).not.toHaveBeenCalled()
    })

    it("adds a job the broker lost, under the same id", async () => {
        const { client, queue } = await build()
        queue.getJobState.mockResolvedValue("unknown")

        await expect(ask(client)).resolves.toBe("added")

        expect(queue.remove).not.toHaveBeenCalled()
        expect(queue.add).toHaveBeenCalledWith(
            "orders",
            { schema: BULLMQ_JOB_SCHEMA, kind: "enqueued", payload: { orderId: "order-1" }, correlationId: "request-1" },
            expect.objectContaining({ jobId: "outbox-1" }),
        )
    })

    it("removes a job the broker keeps as failed before it adds it, for the broker ignores an id it holds", async () => {
        const { client, queue } = await build()
        queue.getJobState.mockResolvedValue("failed")

        await expect(ask(client)).resolves.toBe("added")

        expect(queue.remove).toHaveBeenCalledWith("outbox-1")
        expect(queue.remove.mock.invocationCallOrder[0]).toBeLessThan(queue.add.mock.invocationCallOrder[0] ?? 0)
    })

    it("does not run a job the broker has finished a second time", async () => {
        const { client, queue } = await build()
        queue.getJobState.mockResolvedValue("completed")

        await expect(ask(client)).resolves.toBe("finished")

        expect(queue.add).not.toHaveBeenCalled()
    })

    it.each<[unknown, boolean]>([
        [undefined, false],
        [null, false],
        [{ key: "sweep" }, true],
    ])("says of a scheduler lookup of %j that it is held: %s", async (found, held) => {
        const { client, queue } = await build()
        queue.getJobScheduler.mockResolvedValue(found)

        await expect(client.holdsScheduler({ queue: "sweep", id: "sweep-every-minute", everyMs: 60_000 })).resolves.toBe(held)

        expect(queue.getJobScheduler).toHaveBeenCalledWith("sweep-every-minute")
    })
})

describe("BullmqQueueTransportClient persistence", () => {
    const jobs = [
        { queue: "orders", jobId: "outbox-1" },
        { queue: "orders", jobId: "outbox-2" },
        { queue: "billing", jobId: "outbox-3" },
    ]

    it("waits once per queue for the append-only file, then finds every job still held", async () => {
        const { client, queue, commands } = await build()
        commands.call.mockResolvedValue([1, 0])
        queue.getJobState.mockResolvedValue("waiting")

        await expect(client.persist(jobs)).resolves.toBeUndefined()

        expect(commands.call.mock.calls).toEqual([
            ["WAITAOF", 1, 0, 5000],
            ["WAITAOF", 1, 0, 5000],
        ])
        expect(queue.getJobState.mock.calls).toEqual([["outbox-1"], ["outbox-2"], ["outbox-3"]])
    })

    it.each([[[0, 0]], ["OK"]])(
        "refuses when Redis does not report the jobs written to its append-only file (%j)",
        async (reply) => {
            const { client, queue, commands } = await build()
            commands.call.mockResolvedValue(reply)

            const refusal = client.persist(jobs)

            await expect(refusal).rejects.toBeInstanceOf(QueueError)
            await expect(refusal).rejects.toMatchObject({
                code: QueueErrorCode.NotPersisted,
                params: { queue: "orders" },
            })
            expect(queue.getJobState).not.toHaveBeenCalled()
        },
    )

    it("refuses when the queue's connection cannot send the wait at all", async () => {
        const { client, queue } = await build()
        queue.getBackend.mockReturnValue({ client: Promise.resolve({}) })

        await expect(client.persist(jobs)).rejects.toMatchObject({ code: QueueErrorCode.NotPersisted })
        expect(queue.getJobState).not.toHaveBeenCalled()
    })

    it("refuses a job a restarted Redis no longer holds, although the wait answered on its new connection", async () => {
        const { client, queue, commands } = await build()
        commands.call.mockResolvedValue([1, 0])
        queue.getJobState.mockImplementation((jobId) => Promise.resolve(jobId === "outbox-2" ? "unknown" : "waiting"))

        const refusal = client.persist(jobs)

        await expect(refusal).rejects.toBeInstanceOf(QueueError)
        await expect(refusal).rejects.toMatchObject({
            code: QueueErrorCode.JobLost,
            params: { queue: "orders", jobId: "outbox-2" },
        })
    })
})

describe("BullmqQueueTransportClient worker deliveries", () => {
    it("starts a worker that translates BullMQ jobs into queue deliveries", async () => {
        const { client, factory } = await build()
        const handler = mock<QueueHandler>({ queue: "orders" })
        handler.handle.mockResolvedValue(undefined)

        await client.work(handler, 3)

        expect(factory.worker).toHaveBeenCalledWith("orders", expect.any(Function), {
            prefix: "spec.",
            connection: { host: "redis.test", port: 6380, db: 7, maxRetriesPerRequest: null },
            concurrency: 3,
            maxStalledCount: MAX_STALLED,
        })
        const processor = factory.worker.mock.calls[0]?.[1]
        await processor?.(
            mock<BullmqJob>({
                id: "job-1",
                data: {
                    schema: BULLMQ_JOB_SCHEMA,
                    kind: "enqueued",
                    payload: { orderId: "order-1" },
                    correlationId: "request-1",
                },
            }),
        )
        await processor?.({
            data: { schema: BULLMQ_JOB_SCHEMA, kind: "scheduled", payload: { orderId: "order-2" } },
        } satisfies BullmqJob)
        await processor?.({
            id: "tick-3",
            data: { schema: BULLMQ_JOB_SCHEMA, kind: "scheduled", payload: {} },
        } satisfies BullmqJob)

        expect(handler.handle).toHaveBeenNthCalledWith(1, {
            id: "job-1",
            correlationId: "request-1",
            queue: "orders",
            payload: { orderId: "order-1" },
        })
        expect(handler.handle).toHaveBeenNthCalledWith(2, {
            id: "",
            correlationId: MINTED_ID,
            queue: "orders",
            payload: { orderId: "order-2" },
        })
        expect(handler.handle).toHaveBeenNthCalledWith(3, {
            id: "tick-3",
            correlationId: "tick-3",
            queue: "orders",
            payload: {},
        })
    })
})

describe("BullmqQueueTransportClient deferrals and ticks", () => {
    it("passes the deferral of the handler on to the worker", async () => {
        const { client, factory } = await build()
        const handler = mock<QueueHandler>({ queue: "orders" })
        const deferral = { redeliverAt: new Date("2026-02-03T04:06:06.000Z") }
        handler.handle.mockResolvedValue(deferral)
        await client.work(handler, 3)
        const data = { schema: BULLMQ_JOB_SCHEMA, kind: "enqueued", payload: {}, correlationId: "request-1" }

        await expect(factory.worker.mock.calls[0]?.[1]({ id: "job-1", data })).resolves.toBe(deferral)
    })

    it("writes the id of a scheduler tick without a colon, and keeps the id BullMQ gave as its correlation", async () => {
        const { client, factory } = await build()
        const handler = mock<QueueHandler>({ queue: "orders" })
        await client.work(handler, 3)
        const data = { schema: BULLMQ_JOB_SCHEMA, kind: "scheduled", payload: {} }

        await factory.worker.mock.calls[0]?.[1]({ id: "repeat:sweep:1770091506000", data })

        expect(handler.handle).toHaveBeenCalledWith({
            id: "repeat%3Asweep%3A1770091506000",
            correlationId: "repeat:sweep:1770091506000",
            queue: "orders",
            payload: {},
        })
    })
})

describe("BullmqQueueTransportClient stored envelopes", () => {
    it("preserves the payload and correlation through retries", async () => {
        const { client, factory, ids } = await build()
        const handler = mock<QueueHandler>({ queue: "orders" })
        await client.work(handler, 3)
        const processor = factory.worker.mock.calls[0]?.[1]
        const payload = { orderId: "overdue", kind: "expire-order", payload: { reason: "unpaid" } }
        const data = { schema: BULLMQ_JOB_SCHEMA, kind: "enqueued", payload, correlationId: "request-1" }

        await processor?.({ id: "retry-job", data })
        await processor?.({ id: "retry-job", data })

        expect(handler.handle).toHaveBeenNthCalledWith(1, {
            id: "retry-job",
            queue: "orders",
            payload,
            correlationId: "request-1",
        })
        expect(handler.handle).toHaveBeenNthCalledWith(2, {
            id: "retry-job",
            queue: "orders",
            payload,
            correlationId: "request-1",
        })
        expect(ids.issued).toEqual([])
    })

    it.each(["enqueued", "scheduled"])("keeps nested business fields even when kind is %s", async (kind) => {
        const { client, factory, ids } = await build()
        const handler = mock<QueueHandler>({ queue: "orders" })
        await client.work(handler, 3)
        const processor = factory.worker.mock.calls[0]?.[1]
        const payload = {
            schema: "order/business",
            kind,
            correlationId: "business\nkey",
            payload: { orderId: "order-1" },
        }

        const data = { schema: BULLMQ_JOB_SCHEMA, kind, payload, correlationId: "request-2" }
        await processor?.({ id: "collision", data })

        expect(handler.handle).toHaveBeenCalledWith({
            id: "collision",
            queue: "orders",
            payload,
            correlationId: "request-2",
        })
        expect(ids.issued).toEqual([])
    })
})

describe("BullmqQueueTransportClient correlation roots and marked envelopes", () => {
    it("mints for a tick without an id and accepts explicit scheduled correlation", async () => {
        const { client, factory, ids } = await build()
        const handler = mock<QueueHandler>({ queue: "orders" })
        await client.work(handler, 3)
        const processor = factory.worker.mock.calls[0]?.[1]

        await processor?.({ data: { schema: BULLMQ_JOB_SCHEMA, kind: "scheduled", payload: {} } })
        await processor?.({
            data: { schema: BULLMQ_JOB_SCHEMA, kind: "scheduled", payload: {}, correlationId: "upstream-tick" },
        })

        expect(handler.handle.mock.calls.map(([delivery]) => delivery.correlationId)).toEqual([
            MINTED_ID,
            "upstream-tick",
        ])
        expect(ids.issued).toEqual([MINTED_ID])
    })

    it.each<unknown>([
        null,
        { orderId: "raw" },
        { kind: "enqueued", payload: {}, correlationId: "request-1" },
        { schema: "starci/another-queue", kind: "enqueued", payload: {}, correlationId: "request-1" },
        { schema: BULLMQ_JOB_SCHEMA, kind: "unknown", payload: {} },
        { schema: BULLMQ_JOB_SCHEMA, kind: "enqueued", payload: {}, correlationId: undefined },
        { schema: BULLMQ_JOB_SCHEMA, kind: "enqueued", payload: null, correlationId: "request-1" },
        { schema: BULLMQ_JOB_SCHEMA, kind: "enqueued", payload: {}, correlationId: "bad\nidentity" },
        { schema: BULLMQ_JOB_SCHEMA, kind: "scheduled", payload: {}, correlationId: undefined },
    ])("rejects malformed current data before business delivery (%j)", async (data) => {
        const { client, factory } = await build()
        const handler = mock<QueueHandler>({ queue: "orders" })
        await client.work(handler, 3)
        const processor = factory.worker.mock.calls[0]?.[1]

        await expect(processor?.({ id: "stored-job", data })).rejects.toMatchObject({
            code: QueueErrorCode.MalformedMessage,
        })
        expect(handler.handle).not.toHaveBeenCalled()
    })
})

describe("BullmqQueueTransportClient driver errors", () => {
    it("routes queue driver errors through the logger once per queue", async () => {
        const { client, queue, logger } = await build()
        await client.add("orders", "outbox-1", {}, "request-1")
        await client.add("orders", "outbox-2", {}, "request-2")
        const cause = new Error("redis connection lost")

        const listener = queue.on.mock.calls[0]?.[1]
        listener?.(cause)

        expect(queue.on).toHaveBeenCalledTimes(1)
        expect(queue.on).toHaveBeenCalledWith("error", expect.any(Function))
        expect(logger.error).toHaveBeenCalledWith(QueueLogEvent.QueueFailed, cause, { queue: "orders" })
    })

    it("routes worker driver errors through the logger", async () => {
        const { client, worker, logger } = await build()
        await client.work(mock<QueueHandler>({ queue: "orders" }), 3)
        const cause = new Error("blocking redis connection lost")

        const listener = worker.on.mock.calls[0]?.[1]
        listener?.(cause)

        expect(worker.on).toHaveBeenCalledWith("error", expect.any(Function))
        expect(logger.error).toHaveBeenCalledWith(QueueLogEvent.WorkerFailed, cause, { queue: "orders" })
    })
})

describe("BullmqQueueTransportClient wait and shutdown", () => {
    it("waits for the requested delay", async () => {
        jest.useFakeTimers()
        try {
            const { client } = await build()

            const waiting = client.wait(250)
            await jest.advanceTimersByTimeAsync(250)

            await expect(waiting).resolves.toBeUndefined()
        } finally {
            jest.useRealTimers()
        }
    })

    it("closes workers before queues", async () => {
        const { client, queue, worker } = await build()
        const handler = mock<QueueHandler>({ queue: "orders" })
        let finishWorkerClose: (() => void) | undefined
        worker.close.mockReturnValue(
            new Promise((resolve) => {
                finishWorkerClose = resolve
            }),
        )
        await client.add("orders", "outbox-1", {}, "request-1")
        await client.work(handler, 3)

        const closing = client.close()

        expect(worker.close).toHaveBeenCalledWith(true)
        expect(queue.close).not.toHaveBeenCalled()
        finishWorkerClose?.()
        await closing
        expect(queue.close).toHaveBeenCalledTimes(1)
    })
})
