import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { Test } from "@nestjs/testing"
import {
    BUS,
    BUS_TRANSPORT,
    BusConsumerRegistry,
    BusModule,
    EventEmitterTransportAdapter,
    InboxDeduplicator,
    InjectBus,
    NatsJetStreamTransportAdapter,
    OutboxRelayService,
    defineEvent,
} from "./index.ts"
import type { BusOutboxRow, BusStorePort, MessageBus, MessageConsumer } from "./index.ts"
import { MemoryOwedEvents, busTestingModule, createMemoryBus } from "./testing/index.ts"

const createStore = (): { readonly store: BusStorePort; readonly rows: BusOutboxRow[] } => {
    const rows: BusOutboxRow[] = []
    const sent = new Set<string>()
    const inbox = new Set<string>()
    return {
        rows,
        store: {
            owed: new MemoryOwedEvents(),
            writeOutbox(_tx, row): Promise<void> {
                rows.push(row)
                return Promise.resolve()
            },
            readPending(limit): Promise<readonly BusOutboxRow[]> {
                return Promise.resolve(rows.filter((r) => !sent.has(r.id)).slice(0, limit))
            },
            markSent(ids): Promise<void> {
                for (const id of ids) sent.add(id)
                return Promise.resolve()
            },
            claimInbox(_tx, consumer, dedupeKey): Promise<boolean> {
                const key = `${consumer}:${dedupeKey}`
                if (inbox.has(key)) return Promise.resolve(false)
                inbox.add(key)
                return Promise.resolve(true)
            },
        },
    }
}

const taskDone = defineEvent({
    topic: "tasks.done",
    version: 1,
    consumers: ["task-audit"],
    parse: (raw: unknown): { readonly taskId: string } => {
        if (typeof raw !== "object" || raw === null || typeof (raw as { taskId?: unknown }).taskId !== "string") {
            throw new Error("bad task payload")
        }
        return { taskId: (raw as { taskId: string }).taskId }
    },
})

describe("BusModule and BusConsumerRegistry", () => {
    it("provides only MessageBus and InboxDeduplicator when outboxOnly is true", async () => {
        const { store, rows } = createStore()
        const moduleRef = await Test.createTestingModule({
            imports: [BusModule.register({ isGlobal: true, outboxOnly: true, store })],
        }).compile()

        await moduleRef.init()

        const bus = moduleRef.get<MessageBus>(BUS)
        const inbox = moduleRef.get(InboxDeduplicator)
        assert.ok(bus)
        assert.ok(inbox)

        assert.throws(() => moduleRef.get(OutboxRelayService))
        assert.throws(() => moduleRef.get(BUS_TRANSPORT))

        await bus.publish(taskDone.create({ taskId: "t-1" }, "task:t-1"), {}, "corr-1")
        assert.equal(rows.length, 1)

        await moduleRef.close()
    })

    it("wires default EventEmitter adapter, OutboxRelayService, and BusConsumerRegistry when outboxOnly is false", async () => {
        const { store } = createStore()
        const moduleRef = await Test.createTestingModule({
            imports: [BusModule.register({ store, sender: "tasks", pollIntervalMs: 5_000 })],
        }).compile()

        await moduleRef.init()

        const bus = moduleRef.get<MessageBus>(BUS)
        const relay = moduleRef.get(OutboxRelayService)
        const registry = moduleRef.get(BusConsumerRegistry)
        const transport = moduleRef.get<EventEmitterTransportAdapter>(BUS_TRANSPORT)

        assert.ok(transport instanceof EventEmitterTransportAdapter)

        const seen: string[] = []
        const consumer: MessageConsumer<{ readonly taskId: string }> = {
            name: "task-audit",
            topic: "tasks.done",
            handle: async (delivery) => {
                seen.push(delivery.envelope.payload.taskId)
                await delivery.ack()
            },
        }

        const sub = await registry.register(consumer)
        assert.equal(registry.activeCount, 1)

        await bus.publish(taskDone.create({ taskId: "t-2" }, "task:t-2"), {}, "corr-2")
        await relay.drainOnce()
        assert.deepEqual(seen, ["t-2"])

        await sub.unsubscribe()
        assert.equal(registry.activeCount, 0)

        await registry.register(consumer)
        assert.equal(registry.activeCount, 1)

        await moduleRef.close()
        assert.equal(registry.activeCount, 0)
    })

    it("supports custom and nats adapter configurations", async () => {
        const { store } = createStore()
        const customTransport = new EventEmitterTransportAdapter()

        const customRef = await Test.createTestingModule({
            imports: [BusModule.register({ store, sender: "tasks", adapter: { kind: "custom", transport: customTransport } })],
        }).compile()
        assert.equal(customRef.get(BUS_TRANSPORT), customTransport)
        await customRef.close()

        const natsDynamic = BusModule.register({
            store,
            sender: "tasks",
            adapter: { kind: "nats", servers: ["nats://127.0.0.1:4222"], stream: "APP" },
        })
        const transportProvider = natsDynamic.providers?.find(
            (provider) => typeof provider === "object" && "provide" in provider && provider.provide === BUS_TRANSPORT,
        )
        assert.ok(transportProvider !== undefined && "useValue" in transportProvider)
        assert.ok(transportProvider.useValue instanceof NatsJetStreamTransportAdapter)
        assert.equal(transportProvider.useValue.stream, "APP")
    })

    it("refuses a relay without the name of its service", () => {
        assert.throws(() => BusModule.register({ store: createStore().store }), (error: Error) => error.message === "BUS_CONFIG_INVALID")
    })

    it("exposes InjectBus parameter decorator", () => {
        const decorator = InjectBus()
        assert.equal(typeof decorator, "function")
    })
})

describe("@starci/bus/testing", () => {
    it("records published events and dispatches them to subscribed consumers in-memory", async () => {
        const memoryBus = createMemoryBus()
        const moduleRef = await Test.createTestingModule({
            imports: [busTestingModule(memoryBus)],
        }).compile()

        const bus = moduleRef.get<MessageBus>(BUS)
        assert.equal(bus, memoryBus)

        const received: string[] = []
        const sub = memoryBus.subscribe<{ readonly taskId: string }>({
            name: "memory-consumer",
            topic: "tasks.done",
            handle: async (delivery) => {
                received.push(delivery.envelope.payload.taskId)
                await delivery.ack()
            },
        })

        await bus.publish(taskDone.create({ taskId: "m-1" }, "task:m-1"), { tx: 1 }, "corr-m1")
        assert.equal(memoryBus.published.length, 1)
        assert.equal(memoryBus.byTopic("tasks.done").length, 1)
        assert.equal(memoryBus.byTopic("other.topic").length, 0)

        assert.equal(await memoryBus.drain(), 1)
        assert.deepEqual(received, ["m-1"])
        assert.equal(await memoryBus.drain(), 0)

        await sub.unsubscribe()
        memoryBus.clear()
        assert.equal(memoryBus.published.length, 0)

        await moduleRef.close()
    })
})
