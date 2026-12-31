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
import { MemoryOwedEvents } from "./testing/index.ts"
import type { BusConsumerState, BusOutboxRow, BusStorePort, DomainEventEnvelope, MessageTransportAdapter } from "./index.ts"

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

    return { store: { ...store, owed: new MemoryOwedEvents() }, rows, sent, inbox }
}

const invoiceCreated = defineEvent({
    topic: "billing.invoice.created",
    version: 1,
    consumers: ["test-consumer"],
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
            consumers: ["test-consumer"],
        })

        const failingStore: BusStorePort = {
            ...store,
            writeOutbox: () => Promise.reject(new Error("db down")),
        }
        const failingBus = new OutboxMessageBus(failingStore)
        await assert.rejects(
            () => bus.publish({ ...event, consumers: [] }, {}, "corr-1"),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.NoConsumer,
        )
        assert.equal(rows.length, 1)
        await assert.rejects(
            () => failingBus.publish(event, {}, "corr-1"),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.StoreFailed,
        )

        await assert.rejects(
            () => bus.publish(event, undefined, "corr-1"),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.TransactionRequired,
        )
    })

    it("deduplicates inbox claims and enforces atomic transactions in runOnce", async () => {
        const { store, inbox } = createInMemoryStore()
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
            () => deduplicator.runOnce(undefined, "ledger-worker", "inv:no-tx", () => Promise.resolve("nope")),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.TransactionRequired,
        )

        const transactionalStore: BusStorePort = {
            ...store,
            withTransaction: async <TResult>(work: (tx: unknown) => Promise<TResult>): Promise<TResult> => {
                const snapshot = new Set(inbox)
                try {
                    return await work({ managed: true })
                } catch (cause) {
                    inbox.clear()
                    for (const key of snapshot) inbox.add(key)
                    throw cause
                }
            },
        }
        const txDeduplicator = new InboxDeduplicator(transactionalStore)
        await assert.rejects(
            () => txDeduplicator.runOnce(undefined, "ledger-worker", "inv:rollback", () => Promise.reject(new Error("boom"))),
            /boom/,
        )
        const retryAfterRollback = await txDeduplicator.runOnce(undefined, "ledger-worker", "inv:rollback", () => Promise.resolve("recovered"))
        assert.deepEqual(retryAfterRollback, { executed: true, result: "recovered" })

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

        const relay = new OutboxRelayService(store, adapter, { sender: "billing", pollIntervalMs: 50, batchSize: 10 })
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
            hearReports: () => Promise.resolve(),
            sendAgain: () => Promise.resolve(),
        }

        const relay = new OutboxRelayService(store, slowAdapter, { sender: "billing", pollIntervalMs: 5_000 })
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
            () => new OutboxRelayService(store, adapter, { sender: "billing", pollIntervalMs: 0 }),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.ConfigInvalid,
        )

        assert.throws(
            () => new OutboxRelayService(store, adapter, { sender: "billing", batchSize: -1 }),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.ConfigInvalid,
        )

        assert.throws(
            () => new OutboxRelayService(store, adapter, { sender: " " }),
            (err: unknown) => err instanceof BusError && err.params.field === "sender",
        )
        const writer: BusStorePort = {
            writeOutbox: (tx, row) => store.writeOutbox(tx, row),
            readPending: (limit) => store.readPending(limit),
            markSent: (ids) => store.markSent(ids),
            claimInbox: (tx, consumer, dedupeKey) => store.claimInbox(tx, consumer, dedupeKey),
        }
        assert.throws(
            () => new OutboxRelayService(writer, adapter, { sender: "billing" }),
            (err: unknown) => err instanceof BusError && err.params.field === "store.owed",
        )

        const errors: unknown[] = []
        const failingStore: BusStorePort = {
            ...store,
            readPending: () => Promise.reject(new Error("read failed")),
        }
        const relay = new OutboxRelayService(failingStore, adapter, {
            sender: "billing",
            onError: (err) => {
                errors.push(err)
            },
        })
        relay.nudge()
        await new Promise((resolve) => setTimeout(resolve, 20))
        assert.equal(errors.length, 1)
    })

    it("closes what each consumer handled, and leaves open what one failed on, without holding up the batch", async () => {
        const { store, sent } = createInMemoryStore()
        const bus = new OutboxMessageBus(store)
        const adapter = new EventEmitterTransportAdapter()
        const relay = new OutboxRelayService(store, adapter, { sender: "billing", pollIntervalMs: 60_000 })
        await relay.onModuleInit()
        await adapter.subscribe("billing.invoice.created", "test-consumer", (delivery) =>
            ((delivery.envelope.payload as { invoiceId?: string }).invoiceId === "inv-1" ? Promise.reject(new Error("no")) : Promise.resolve()))
        await bus.publish(invoiceCreated.create({ invoiceId: "inv-1" }, "inv:1"), {}, "corr-1")
        await bus.publish(invoiceCreated.create({ invoiceId: "inv-2" }, "inv:2"), {}, "corr-2")
        assert.equal(await relay.drainOnce(), 2)
        assert.equal(sent.size, 2)
        assert.deepEqual((await store.owed?.close())?.map(({ correlationId }) => correlationId), ["corr-1"])
        assert.deepEqual(await relay.awaitingFix(), [])
        assert.equal(await relay.resume({ consumer: "test-consumer" }), 0)
        await relay.onModuleDestroy()
    })

    it("gives the metrics the read of what each consumer is owed, and starts also when they fail", async () => {
        const { store } = createInMemoryStore()
        const bus = new OutboxMessageBus(store)
        const reads: (() => Promise<readonly BusConsumerState[]>)[] = []
        const settled = (): void => undefined
        const relay = new OutboxRelayService(store, new EventEmitterTransportAdapter(), { sender: "billing", pollIntervalMs: 60_000, metrics: { settled, state: (read) => { reads.push(read) } } })
        await relay.onModuleInit()
        await bus.publish(invoiceCreated.create({ invoiceId: "inv-1" }, "inv:1"), {}, "corr-1")
        await relay.drainOnce()
        assert.deepEqual(await Promise.all(reads.map((read) => read())), [[{ consumer: "test-consumer", pending: 1, parked: 0 }]])
        await relay.onModuleDestroy()

        const errors: unknown[] = []
        const broken = new Error("no metrics")
        const other = new OutboxRelayService(store, new EventEmitterTransportAdapter(), {
            sender: "billing", pollIntervalMs: 60_000, metrics: { settled, state: () => { throw broken } }, onError: (error) => { errors.push(error) },
        })
        await other.onModuleInit()
        assert.deepEqual(errors, [broken])
        await other.onModuleDestroy()
    })

    it("marks only the confirmed prefix when a transport batch fails mid-flight", async () => {
        const { store, sent } = createInMemoryStore()
        const bus = new OutboxMessageBus(store)
        await bus.publish(invoiceCreated.create({ invoiceId: "inv-p1" }, "inv:p1"), {}, "corr-p1")
        await bus.publish(invoiceCreated.create({ invoiceId: "inv-p2" }, "inv:p2"), {}, "corr-p2")

        let failSecond = true
        const adapter = new EventEmitterTransportAdapter()
        await adapter.subscribe("billing.invoice.created", "partial-consumer", async (delivery) => {
            if (failSecond && (delivery.envelope.payload as { invoiceId?: string }).invoiceId === "inv-p2") {
                await delivery.nack(true)
                return
            }
            await delivery.ack()
        })

        const relay = new OutboxRelayService(store, adapter, { sender: "billing", pollIntervalMs: 5_000, batchSize: 10 })
        await assert.rejects(
            () => relay.drainOnce(),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.TransportPublishFailed,
        )
        assert.equal(sent.size, 1)

        failSecond = false
        const retried = await relay.drainOnce()
        assert.equal(retried, 1)
        assert.equal(sent.size, 2)
    })
})

describe("an outbox row that names no consumer", () => {
    const rowOf = (id: string, consumers: readonly string[] = ["test-consumer"]): BusOutboxRow =>
        ({ id, topic: "billing.invoice.created", version: 1, payload: { invoiceId: id }, dedupeKey: `inv:${id}`, correlationId: "c", occurredAt: "2026-01-01T00:00:00.000Z", consumers })

    it("stays pending and fails loudly while the rows behind it are sent, even when such rows fill the batch", async () => {
        const { store, rows, sent } = createInMemoryStore()
        rows.push(rowOf("bad-1", []), rowOf("bad-2", [" "]), rowOf("good-1"), rowOf("good-2"), rowOf("good-3"))
        const relay = new OutboxRelayService(store, new EventEmitterTransportAdapter(), { sender: "billing", batchSize: 2 })
        const refused = (error: unknown): boolean => error instanceof BusError && error.code === BUS_ERROR_CODES.NoConsumer && error.params.eventId === "bad-1,bad-2"

        await assert.rejects(relay.drainOnce(), refused)
        assert.deepEqual([...sent], ["good-1", "good-2"])
        await assert.rejects(relay.drainOnce(), refused)
        assert.deepEqual([...sent], ["good-1", "good-2", "good-3"])
        await assert.rejects(relay.drainOnce(), refused)
        assert.deepEqual((await store.readPending(10)).map((row) => row.id), ["bad-1", "bad-2"])
    })

    it("is told of once for each new row, and is not taken for an outage", async () => {
        const { store, rows } = createInMemoryStore()
        const errors: unknown[] = []
        const failing: unknown[] = []
        const relay = new OutboxRelayService(store, new EventEmitterTransportAdapter(), {
            sender: "billing",
            onError: (error) => { errors.push(error) },
            onFailing: (error) => { failing.push(error) },
        })
        const pass = async (): Promise<void> => {
            relay.nudge()
            await new Promise((resolve) => setImmediate(resolve))
        }

        rows.push(rowOf("bad-1", []))
        await pass()
        await pass()
        assert.deepEqual([errors.length, failing.length], [2, 1])
        rows.push(rowOf("bad-2", []))
        await pass()
        assert.deepEqual([errors.length, failing.length], [3, 2])
    })
})
