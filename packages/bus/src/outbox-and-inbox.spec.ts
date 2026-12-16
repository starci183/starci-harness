import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
    BUS_ERROR_CODES,
    BusError,
    EventEmitterTransportAdapter,
    InboxDeduplicator,
    OutboxMessageBus,
    OutboxRelayService,
    defineEvent,
} from "./index.ts"
import type { BusOutboxRow, BusStorePort, DomainEventEnvelope, MessageTransportAdapter } from "./index.ts"

const createInMemoryStore = (): {
    readonly store: BusStorePort
    readonly rows: BusOutboxRow[]
    readonly sent: Set<string>
    readonly inbox: Set<string>
} => {
    const rows: BusOutboxRow[] = []
    const sent = new Set<string>()
    const inbox = new Set<string>()

    const store: BusStorePort = {
        writeOutbox(_tx, row): Promise<void> {
            rows.push(row)
            return Promise.resolve()
        },
        readPending(limit): Promise<readonly BusOutboxRow[]> {
            return Promise.resolve(rows.filter((row) => !sent.has(row.id)).slice(0, limit))
        },
        markSent(ids): Promise<void> {
            for (const id of ids) sent.add(id)
            return Promise.resolve()
        },
        claimInbox(_tx, consumer, dedupeKey): Promise<boolean> {
            const key = `${consumer}::${dedupeKey}`
            if (inbox.has(key)) return Promise.resolve(false)
            inbox.add(key)
            return Promise.resolve(true)
        },
    }

    return { store, rows, sent, inbox }
}

const invoiceCreated = defineEvent({
    topic: "billing.invoice.created",
    version: 1,
    parse: (raw: unknown): { readonly invoiceId: string } => {
        if (typeof raw !== "object" || raw === null || typeof (raw as { invoiceId?: unknown }).invoiceId !== "string") {
            throw new Error("invalid invoice payload")
        }
        return { invoiceId: (raw as { invoiceId: string }).invoiceId }
    },
})

describe("OutboxMessageBus and InboxDeduplicator", () => {
    it("writes validated outbox rows and wraps store failures", async () => {
        const { store, rows } = createInMemoryStore()
        const fixedDate = new Date("2026-01-01T00:00:00.000Z")
        const bus = new OutboxMessageBus(store, {
            now: () => fixedDate,
            idGenerator: () => "row-1",
        })

        const event = invoiceCreated.create({ invoiceId: "inv-1" }, "inv:inv-1")
        await bus.publish(event, { txId: 1 }, "corr-1")

        assert.equal(rows.length, 1)
        assert.deepEqual(rows[0], {
            id: "row-1",
            topic: "billing.invoice.created",
            version: 1,
            payload: { invoiceId: "inv-1" },
            dedupeKey: "inv:inv-1",
            correlationId: "corr-1",
            occurredAt: "2026-01-01T00:00:00.000Z",
        })

        const failingStore: BusStorePort = {
            ...store,
            writeOutbox: () => Promise.reject(new Error("db down")),
        }
        const failingBus = new OutboxMessageBus(failingStore)
        await assert.rejects(
            () => failingBus.publish(event, {}, "corr-1"),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.StoreFailed,
        )
    })

    it("deduplicates inbox claims and runs work at most once", async () => {
        const { store } = createInMemoryStore()
        const deduplicator = new InboxDeduplicator(store)

        let runs = 0
        const first = await deduplicator.runOnce({}, "ledger-worker", "inv:inv-1", () => {
            runs += 1
            return Promise.resolve("done")
        })
        assert.deepEqual(first, { executed: true, result: "done" })
        assert.equal(runs, 1)

        const duplicate = await deduplicator.runOnce({}, "ledger-worker", "inv:inv-1", () => {
            runs += 1
            return Promise.resolve("should-not-run")
        })
        assert.deepEqual(duplicate, { executed: false })
        assert.equal(runs, 1)

        await assert.rejects(
            () => deduplicator.claim({}, "   ", "inv:inv-1"),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.ConfigInvalid,
        )

        const failingStore: BusStorePort = {
            ...store,
            claimInbox: () => Promise.reject(new Error("lock timeout")),
        }
        const failingDeduplicator = new InboxDeduplicator(failingStore)
        await assert.rejects(
            () => failingDeduplicator.claim({}, "ledger-worker", "inv:inv-2"),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.StoreFailed,
        )
    })
})

describe("OutboxRelayService", () => {
    it("drains pending rows, publishes via adapter, marks sent, and handles nudge + lifecycle", async () => {
        const { store, sent } = createInMemoryStore()
        const bus = new OutboxMessageBus(store)
        const adapter = new EventEmitterTransportAdapter()
        const delivered: DomainEventEnvelope[] = []

        await adapter.subscribe("billing.invoice.created", "test-consumer", async (delivery) => {
            delivered.push(delivery.envelope)
            await delivery.ack()
        })

        const relay = new OutboxRelayService(store, adapter, { pollIntervalMs: 50, batchSize: 10 })
        await relay.onModuleInit()

        assert.equal(await relay.drainOnce(), 0)

        await bus.publish(invoiceCreated.create({ invoiceId: "inv-10" }, "inv:10"), {}, "corr-10")
        const drained = await relay.drainOnce()
        assert.equal(drained, 1)
        assert.equal(sent.size, 1)
        assert.equal(delivered.length, 1)
        assert.equal(delivered[0]?.correlationId, "corr-10")

        await bus.publish(invoiceCreated.create({ invoiceId: "inv-11" }, "inv:11"), {}, "corr-11")
        relay.nudge()
        await new Promise((resolve) => setTimeout(resolve, 30))
        assert.equal(delivered.length, 2)

        await relay.onModuleDestroy()
        relay.nudge()
    })

    it("coalesces concurrent drain calls and re-drains when nudged mid-flight", async () => {
        const { store, sent } = createInMemoryStore()
        const bus = new OutboxMessageBus(store)
        await bus.publish(invoiceCreated.create({ invoiceId: "inv-a" }, "inv:a"), {}, "corr-a")

        let releasePublish: (() => void) | undefined
        const publishedBatches: number[] = []
        let firstCall = true

        const slowAdapter: MessageTransportAdapter = {
            publishBatch: async (envelopes): Promise<void> => {
                publishedBatches.push(envelopes.length)
                if (firstCall) {
                    firstCall = false
                    await new Promise<void>((resolve) => {
                        releasePublish = resolve
                    })
                }
            },
            subscribe: () => Promise.resolve({ unsubscribe: () => Promise.resolve() }),
        }

        const relay = new OutboxRelayService(store, slowAdapter, { pollIntervalMs: 5_000 })
        const firstDrain = relay.drainOnce()
        await new Promise((resolve) => setTimeout(resolve, 5))

        await bus.publish(invoiceCreated.create({ invoiceId: "inv-b" }, "inv:b"), {}, "corr-b")
        const overlappingDrain = relay.drainOnce()

        releasePublish?.()
        await Promise.all([firstDrain, overlappingDrain])
        await new Promise((resolve) => setTimeout(resolve, 20))

        assert.equal(sent.size, 2)
        assert.deepEqual(publishedBatches, [1, 1])
    })

    it("validates configuration and reports background nudge errors via onError", async () => {
        const { store } = createInMemoryStore()
        const adapter = new EventEmitterTransportAdapter()

        assert.throws(
            () => new OutboxRelayService(store, adapter, { pollIntervalMs: 0 }),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.ConfigInvalid,
        )

        assert.throws(
            () => new OutboxRelayService(store, adapter, { batchSize: -1 }),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.ConfigInvalid,
        )

        const errors: unknown[] = []
        const failingStore: BusStorePort = {
            ...store,
            readPending: () => Promise.reject(new Error("read failed")),
        }
        const relay = new OutboxRelayService(failingStore, adapter, {
            onError: (err) => {
                errors.push(err)
            },
        })
        relay.nudge()
        await new Promise((resolve) => setTimeout(resolve, 20))
        assert.equal(errors.length, 1)
    })
})
