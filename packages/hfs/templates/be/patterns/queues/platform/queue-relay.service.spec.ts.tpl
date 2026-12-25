import { Test } from "@nestjs/testing"
import { FakeClock, fakeTransaction, mock, mockEntityManager } from "@starci/jest-preset"
import type { MockEntityManager } from "@starci/jest-preset"
import { CLOCK } from "@modules/platform/clock"
import { LOGGER } from "@modules/platform/logging"
import type { Logger } from "@modules/platform/logging"
import { QUEUE_OPTIONS, QUEUE_RELAY_MANAGERS, QUEUE_TRANSPORT } from "./queue.decorators"
import { OutboxLogEvent } from "@modules/platform/outbox"
import type { QueueOptions } from "./queue.options"
import { QueueRelayService } from "./queue-relay.service"
import { QueueWorkerService } from "./queue-worker.service"
import { QueueLogEvent } from "./queue.log-events"
import { FOLLOW_AFTER_MS, FOLLOW_EVERY_MS } from "./queue.policy"
import type { QueueTransport } from "./queue-transport.port"

// The statements callDbFunction of platform/database sends for the relay's functions.
const SELECT_WAITING_ROWS = 'SELECT * FROM "public"."queue_waiting"($1)'
const MARK_ROWS_SENT = 'SELECT * FROM "public"."queue_mark_sent"($1, $2)'
const FOLLOW_ROWS = 'SELECT * FROM "public"."queue_follow"($1, $2, $3)'
const END_ROW = 'SELECT * FROM "public"."queue_end"($1, $2, $3)'

const AT = "2026-02-03T04:05:06.000Z"
const OPEN_SINCE = new Date(new Date(AT).getTime() - FOLLOW_AFTER_MS)

const options: QueueOptions = {
    schema: "public",
    redisHost: "localhost",
    redisPort: 6379,
    redisDb: 0,
    prefix: "test",
    relayIntervalMs: 100,
    relayBatch: 2,
    concurrency: 1,
    connections: [],
    schedulers: [],
}

const row = (id: string) => ({ id, queue: "mail", payload: { id: `m-${id}` }, correlationId: `request-${id}` })

const build = async (manager: MockEntityManager) => {
    const transport = mock<QueueTransport>()
    const logger = mock<Logger>()
    const workers = mock<QueueWorkerService>()
    workers.keepSchedulers.mockResolvedValue(undefined)
    const clock = new FakeClock(AT)
    const moduleRef = await Test.createTestingModule({
        providers: [
            QueueRelayService,
            { provide: QUEUE_OPTIONS, useValue: options },
            { provide: QUEUE_RELAY_MANAGERS, useValue: [manager] },
            { provide: QUEUE_TRANSPORT, useValue: transport },
            { provide: CLOCK, useValue: clock },
            { provide: QueueWorkerService, useValue: workers },
            { provide: LOGGER, useValue: logger },
        ],
    }).compile()
    return { relay: moduleRef.get(QueueRelayService), transport, logger, workers, clock }
}

describe("QueueRelayService relay", () => {
    it("adds the waiting rows to BullMQ with the row id as the job id and marks them sent once Redis has persisted them", async () => {
        const tx = fakeTransaction(
            mockEntityManager({
                query: [
                    [SELECT_WAITING_ROWS, [row("1"), row("2")]],
                    [MARK_ROWS_SENT, []],
                    [FOLLOW_ROWS, []],
                ],
            }),
        )
        const { relay, transport } = await build(tx.em)

        await expect(relay.relay()).resolves.toBe(2)

        expect(tx.em.query).toHaveBeenNthCalledWith(1, SELECT_WAITING_ROWS, [2])
        expect(transport.add).toHaveBeenNthCalledWith(1, "mail", "1", { id: "m-1" }, "request-1")
        expect(transport.add).toHaveBeenNthCalledWith(2, "mail", "2", { id: "m-2" }, "request-2")
        expect(transport.persist).toHaveBeenCalledWith([
            { queue: "mail", jobId: "1" },
            { queue: "mail", jobId: "2" },
        ])
        expect(transport.persist.mock.invocationCallOrder[0]).toBeGreaterThan(
            transport.add.mock.invocationCallOrder[1] ?? 0,
        )
        expect(tx.em.query).toHaveBeenNthCalledWith(2, MARK_ROWS_SENT, [["1", "2"], new Date(AT)])
        expect(tx.commits).toBe(1)
    })

    it("leaves the rows waiting when Redis has not persisted their jobs, so the next pass adds them again", async () => {
        const tx = fakeTransaction(mockEntityManager({ query: [SELECT_WAITING_ROWS, [row("1")]] }))
        const { relay, transport } = await build(tx.em)
        const lost = new Error("job lost in a Redis restart")
        transport.persist.mockRejectedValue(lost)

        await expect(relay.relay()).rejects.toBe(lost)

        expect(transport.add).toHaveBeenCalledWith("mail", "1", { id: "m-1" }, "request-1")
        expect(tx.rollbacks).toBe(1)
        expect(tx.em.query).toHaveBeenCalledTimes(1)
    })

    it("adds nothing and marks nothing when no row waits", async () => {
        const tx = fakeTransaction(mockEntityManager({ query: [[SELECT_WAITING_ROWS, []], [FOLLOW_ROWS, []]] }))
        const { relay, transport } = await build(tx.em)

        await expect(relay.relay()).resolves.toBe(0)

        expect(transport.add).not.toHaveBeenCalled()
        expect(transport.persist).not.toHaveBeenCalled()
        expect(tx.em.query).not.toHaveBeenCalledWith(MARK_ROWS_SENT, expect.anything())
    })

    it("leaves the rows unmarked when BullMQ refuses, so the next pass adds them again", async () => {
        const tx = fakeTransaction(mockEntityManager({ query: [SELECT_WAITING_ROWS, [row("1")]] }))
        const { relay, transport } = await build(tx.em)
        const failure = new Error("redis down")
        transport.add.mockRejectedValue(failure)

        await expect(relay.relay()).rejects.toBe(failure)

        expect(tx.rollbacks).toBe(1)
        expect(tx.em.query).toHaveBeenCalledTimes(1)
    })
})

describe("QueueRelayService the open rows", () => {
    const open = (id: string, resumeCount = 0) => ({ ...row(id), resumeCount })
    const following = (rows: ReadonlyArray<object>) =>
        fakeTransaction(mockEntityManager({ query: [[SELECT_WAITING_ROWS, []], [FOLLOW_ROWS, rows], [END_ROW, []]] }))

    it("hands over again what the broker lost, under the id of its last resume, and waits until it is persisted", async () => {
        const tx = following([open("1"), open("2", 3)])
        const { relay, transport, logger } = await build(tx.em)
        transport.ensure.mockResolvedValueOnce("held").mockResolvedValueOnce("added")

        await expect(relay.relay()).resolves.toBe(2)

        expect(tx.em.query).toHaveBeenCalledWith(FOLLOW_ROWS, [2, new Date(AT), OPEN_SINCE])
        expect(transport.ensure).toHaveBeenNthCalledWith(1, "mail", "1", { id: "m-1" }, "request-1")
        expect(transport.ensure).toHaveBeenNthCalledWith(2, "mail", "2.r3", { id: "m-2" }, "request-2")
        expect(transport.persist).toHaveBeenCalledWith([{ queue: "mail", jobId: "2.r3" }])
        expect(logger.warn).toHaveBeenCalledWith(QueueLogEvent.HandedAgain, { count: 1 })
        expect(tx.em.query).not.toHaveBeenCalledWith(END_ROW, expect.anything())
    })

    it("ends the row of a job the broker has finished and does not hand it over again", async () => {
        const tx = following([open("1", 2)])
        const { relay, transport, logger } = await build(tx.em)
        transport.ensure.mockResolvedValue("finished")

        await relay.relay()

        expect(tx.em.query).toHaveBeenCalledWith(END_ROW, ["1", 2, new Date(AT)])
        expect(transport.persist).not.toHaveBeenCalled()
        expect(logger.warn).toHaveBeenCalledWith(QueueLogEvent.EndRecovered, { queue: "mail", jobId: "1" })
    })

    it("looks again only after its pause, and keeps the schedulers with every look", async () => {
        const tx = following([open("1")])
        const { relay, transport, workers, clock } = await build(tx.em)
        transport.ensure.mockResolvedValue("held")
        const looks = () => tx.em.query.mock.calls.filter(([statement]) => statement === FOLLOW_ROWS).length

        await relay.relay()
        await relay.relay()
        expect(looks()).toBe(1)
        clock.advance(FOLLOW_EVERY_MS)
        await relay.relay()

        expect(looks()).toBe(2)
        expect(workers.keepSchedulers).toHaveBeenCalledTimes(2)
    })

    it("looks again at once behind a whole batch, for more rows may wait", async () => {
        const tx = following([open("1"), open("2")])
        const { relay, transport } = await build(tx.em)
        transport.ensure.mockResolvedValue("held")

        await relay.relay()
        await relay.relay()

        expect(tx.em.query.mock.calls.filter(([statement]) => statement === FOLLOW_ROWS)).toHaveLength(2)
    })
})

describe("QueueRelayService the loop", () => {
    it("passes again at once after a pass that added rows, pauses on an empty outbox, logs a failed pass and stops on shutdown", async () => {
        const tx = fakeTransaction(
            mockEntityManager({
                query: [
                    [SELECT_WAITING_ROWS, [row("1")]],
                    [MARK_ROWS_SENT, []],
                    [SELECT_WAITING_ROWS, []],
                    [FOLLOW_ROWS, []],
                ],
            }),
        )
        const { relay, transport, logger } = await build(tx.em)
        const failure = new Error("outbox unreadable")
        let waits = 0
        let shutdown: Promise<void> = Promise.resolve()
        let reachedSecondWait: () => void = () => undefined
        const secondWait = new Promise<void>((resolve) => {
            reachedSecondWait = resolve
        })
        transport.wait.mockImplementation(() => {
            waits += 1
            if (waits === 1) tx.em.query.mockRejectedValueOnce(failure)
            else {
                shutdown = relay.onApplicationShutdown()
                reachedSecondWait()
            }
            return Promise.resolve()
        })

        relay.onApplicationBootstrap()
        await secondWait
        await shutdown

        expect(transport.add).toHaveBeenCalledTimes(1)
        expect(transport.wait).toHaveBeenCalledWith(100)
        expect(logger.error).toHaveBeenCalledWith(OutboxLogEvent.RelayFailed, failure, { outbox: "queue" })
    })
})
