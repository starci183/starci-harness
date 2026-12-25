import { Test } from "@nestjs/testing"
import { FakeClock, mock, mockEntityManager } from "@starci/jest-preset"
import { CLOCK } from "@modules/platform/clock"
import { CORRELATION_RUNNER, LOGGER } from "@modules/platform/logging"
import type { CorrelationRunner, Logger } from "@modules/platform/logging"
import type { QueueHandler } from "./queue.contracts"
import { QUEUE_OPTIONS, QUEUE_RELAY_MANAGERS, QUEUE_TRANSPORT } from "./queue.decorators"
import { QueueLogEvent } from "./queue.log-events"
import type { QueueOptions } from "./queue.options"
import type { QueueTransport } from "./queue-transport.port"
import { QueueWorkerService } from "./queue-worker.service"

const options: QueueOptions = {
    schema: "public",
    redisHost: "localhost",
    redisPort: 6379,
    redisDb: 0,
    prefix: "test",
    relayIntervalMs: 100,
    relayBatch: 2,
    concurrency: 3,
    connections: [],
    schedulers: [{ queue: "sweep", id: "sweep-every-minute", everyMs: 60000 }],
}

const AT = "2026-02-03T04:05:06.000Z"
const END_ROW = 'SELECT * FROM "public"."queue_end"($1, $2, $3)'
const ROW = "0197a5c0-7c1e-7000-8000-00000000000a"

const handlerOf = (queue: string): QueueHandler => ({ queue, handle: () => Promise.resolve(undefined) })

const build = async () => {
    const manager = mockEntityManager({ query: [END_ROW, []] })
    const transport = mock<QueueTransport>()
    transport.upsertScheduler.mockResolvedValue(undefined)
    const logger = mock<Logger>()
    const correlation = mock<CorrelationRunner>()
    correlation.run.mockImplementation((_id, work) => work())
    const moduleRef = await Test.createTestingModule({
        providers: [
            QueueWorkerService,
            { provide: QUEUE_OPTIONS, useValue: options },
            { provide: QUEUE_TRANSPORT, useValue: transport },
            { provide: LOGGER, useValue: logger },
            { provide: CORRELATION_RUNNER, useValue: correlation },
            { provide: CLOCK, useValue: new FakeClock(AT) },
            { provide: QUEUE_RELAY_MANAGERS, useValue: [manager] },
        ],
    }).compile()
    return { workers: moduleRef.get(QueueWorkerService), transport, logger, correlation, manager }
}

describe("QueueWorkerService", () => {
    describe("onApplicationBootstrap", () => {
        it("starts one worker per registered queue with the configured concurrency and registers the schedulers", async () => {
            const { workers, transport } = await build()
            const mailHandler = handlerOf("mail")
            const sweepHandler = handlerOf("sweep")
            workers.add(mailHandler)
            workers.add(sweepHandler)

            await workers.onApplicationBootstrap()

            expect(transport.work).toHaveBeenCalledWith(expect.objectContaining({ queue: "mail" }), 3)
            expect(transport.work).toHaveBeenCalledWith(expect.objectContaining({ queue: "sweep" }), 3)
            expect(transport.upsertScheduler).toHaveBeenCalledWith(options.schedulers[0])
        })

        it("keeps the last handler registered for a queue", async () => {
            const { workers, transport } = await build()
            const first = mock<QueueHandler>({ queue: "mail" })
            const second = mock<QueueHandler>({ queue: "mail" })
            second.handle.mockResolvedValue(undefined)
            workers.add(first)
            workers.add(second)

            await workers.onApplicationBootstrap()

            expect(transport.work).toHaveBeenCalledTimes(1)
            const delivery = { id: "job-1", queue: "mail", payload: {}, correlationId: "request-1" }
            await transport.work.mock.calls[0]?.[0].handle(delivery)
            expect(second.handle).toHaveBeenCalledWith(delivery)
            expect(first.handle).not.toHaveBeenCalled()
        })

        it("runs each delivery within its explicitly carried logging context", async () => {
            const { workers, transport, correlation } = await build()
            const handler = mock<QueueHandler>({ queue: "mail" })
            handler.handle.mockResolvedValue(undefined)
            workers.add(handler)
            await workers.onApplicationBootstrap()
            const delivery = { id: "job-1", queue: "mail", payload: {}, correlationId: "request-1" }

            await transport.work.mock.calls[0]?.[0].handle(delivery)

            expect(correlation.run).toHaveBeenCalledWith("request-1", expect.any(Function))
            expect(handler.handle).toHaveBeenCalledWith(delivery)
        })

        it("logs a scheduler that cannot be registered and still starts the app", async () => {
            const { workers, transport, logger } = await build()
            const failure = new Error("redis down")
            transport.upsertScheduler.mockRejectedValue(failure)

            await expect(workers.onApplicationBootstrap()).resolves.toBeUndefined()

            expect(logger.error).toHaveBeenCalledWith(QueueLogEvent.SchedulerFailed, failure, {
                scheduler: "sweep-every-minute",
            })
        })
    })
})

describe("QueueWorkerService the end of a job", () => {
    const delivered = async (id: string, handle: QueueHandler["handle"]) => {
        const built = await build()
        built.workers.add({ queue: "mail", handle })
        await built.workers.onApplicationBootstrap()
        const run = () => built.transport.work.mock.calls[0]?.[0].handle({ id, queue: "mail", payload: {}, correlationId: "request-1" })
        return { ...built, run }
    }

    it("ends the outbox row when the handler returns, under the resume of the delivery", async () => {
        const first = await delivered(ROW, () => Promise.resolve(undefined))
        await first.run()
        expect(first.manager.query).toHaveBeenCalledWith(END_ROW, [ROW, 0, new Date(AT)])

        const resumed = await delivered(`${ROW}.r2`, () => Promise.resolve(undefined))
        await resumed.run()
        expect(resumed.manager.query).toHaveBeenCalledWith(END_ROW, [ROW, 2, new Date(AT)])
    })

    it("leaves the row open when the handler throws or hands the delivery back", async () => {
        const failure = new Error("the work failed")
        const thrown = await delivered(ROW, () => Promise.reject(failure))
        await expect(thrown.run()).rejects.toBe(failure)
        expect(thrown.manager.query).not.toHaveBeenCalled()

        const deferral = { redeliverAt: new Date(AT) }
        const deferred = await delivered(ROW, () => Promise.resolve(deferral))
        await expect(deferred.run()).resolves.toBe(deferral)
        expect(deferred.manager.query).not.toHaveBeenCalled()
    })

    it("asks nothing of the outbox for the tick of a scheduler, which has no row", async () => {
        const tick = await delivered("repeat%3Asweep-every-minute%3A1770091506000", () => Promise.resolve(undefined))

        await tick.run()

        expect(tick.manager.query).not.toHaveBeenCalled()
    })

    it("does not run the job again because its end could not be written", async () => {
        const failure = new Error("the database is away")
        const { run, manager, logger } = await delivered(ROW, () => Promise.resolve(undefined))
        manager.query.mockRejectedValue(failure)

        await expect(run()).resolves.toBeUndefined()

        expect(logger.error).toHaveBeenCalledWith(QueueLogEvent.EndNotRecorded, failure, { queue: "mail", jobId: ROW })
    })
})

describe("QueueWorkerService the schedulers a broker lost", () => {
    it("registers again only what the broker no longer holds, once the workers have started", async () => {
        const { workers, transport, logger } = await build()
        await workers.keepSchedulers()
        expect(transport.holdsScheduler).not.toHaveBeenCalled()

        await workers.onApplicationBootstrap()
        transport.holdsScheduler.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
        await workers.keepSchedulers()
        expect(transport.upsertScheduler).toHaveBeenCalledTimes(1)
        await workers.keepSchedulers()

        expect(transport.upsertScheduler).toHaveBeenCalledTimes(2)
        expect(logger.warn).toHaveBeenCalledWith(QueueLogEvent.SchedulerRestored, { scheduler: "sweep-every-minute" })
    })
})

describe("QueueWorkerService redelivery and shutdown", () => {
    describe("redeliver", () => {
        it("adds the parked delivery under its new id and waits until Redis holds it", async () => {
            const { workers, transport } = await build()
            transport.add.mockResolvedValue(undefined)
            transport.persist.mockResolvedValue(undefined)

            await workers.redeliver("mail", "job-1.r1", { orderId: "o-1" }, "req-1")

            expect(transport.add).toHaveBeenCalledWith("mail", "job-1.r1", { orderId: "o-1" }, "req-1")
            expect(transport.persist).toHaveBeenCalledWith([{ queue: "mail", jobId: "job-1.r1" }])
        })
    })

    describe("onApplicationShutdown", () => {
        it("closes the workers and the queues", async () => {
            const { workers, transport } = await build()

            await workers.onApplicationShutdown()

            expect(transport.close).toHaveBeenCalledTimes(1)
        })
    })
})
