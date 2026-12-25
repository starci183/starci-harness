import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Module } from "@nestjs/common"
import type { DynamicModule } from "@nestjs/common"
import { BusConsumerRegistry } from "../consumer-registry.ts"
import { assertValidConsumers, assertValidCorrelationId, assertValidDedupeKey, assertValidTopic, assertValidVersion } from "../events.ts"
import { BUS } from "../tokens.ts"
import type {
    DomainEventEnvelope,
    MessageBus,
    MessageConsumer,
    MessageDelivery,
    MessageSubscription,
    MessageTransportAdapter,
    TypedDomainEvent,
} from "../types.ts"

export { MemoryOwedEvents } from "./memory-owed-events.ts"
export { verifyOwedEventsContract } from "./owed-events.contract.ts"

/** One event recorded by `MemoryBus`. */
export interface RecordedBusEvent<TPayload extends object = Record<string, unknown>> {
    readonly envelope: DomainEventEnvelope<TPayload>
    readonly tx: unknown
}

type ConsumerEntry = MessageConsumer

/** In-memory `MessageBus` for unit and integration tests: records published events and dispatches them to registered consumers. */
export class MemoryBus implements MessageBus {
    readonly #published: RecordedBusEvent[] = []
    readonly #consumers: ConsumerEntry[] = []
    #dispatchedCount = 0

    publish<TPayload extends object>(event: TypedDomainEvent<TPayload>, tx: unknown, correlationId: string): Promise<void> {
        const topic = assertValidTopic(event.topic)
        const version = assertValidVersion(event.version)
        assertValidConsumers(topic, event.consumers)
        const dedupeKey = assertValidDedupeKey(event.dedupeKey)
        const validCorrelationId = assertValidCorrelationId(correlationId)

        const envelope: DomainEventEnvelope<Record<string, unknown>> = {
            id: randomUUID(),
            topic,
            version,
            payload: event.payload as Record<string, unknown>,
            dedupeKey,
            correlationId: validCorrelationId,
            occurredAt: new Date().toISOString(),
        }

        this.#published.push({ envelope, tx })
        return Promise.resolve()
    }

    /** All recorded events, oldest first. */
    get published(): readonly RecordedBusEvent[] {
        return this.#published
    }

    /** Returns recorded events matching `topic`, oldest first. */
    byTopic(topic: string): readonly RecordedBusEvent[] {
        return this.#published.filter((entry) => entry.envelope.topic === topic)
    }

    /** Registers a consumer to receive events dispatched via `dispatch` or `drain`. */
    subscribe<TPayload extends object>(consumer: MessageConsumer<TPayload>): MessageSubscription {
        const entry = consumer as unknown as ConsumerEntry
        this.#consumers.push(entry)
        return {
            unsubscribe: (): Promise<void> => {
                const index = this.#consumers.indexOf(entry)
                if (index >= 0) {
                    this.#consumers.splice(index, 1)
                }
                return Promise.resolve()
            },
        }
    }

    /** Dispatches a single envelope directly to all registered consumers matching its topic. */
    async dispatch<TPayload extends object>(envelope: DomainEventEnvelope<TPayload>): Promise<void> {
        const matching = this.#consumers.filter((consumer) => consumer.topic === envelope.topic)
        for (const consumer of matching) {
            const delivery: MessageDelivery = {
                envelope: envelope as DomainEventEnvelope<Record<string, unknown>>,
                ack: () => Promise.resolve(),
                nack: () => Promise.resolve(),
            }
            await consumer.handle(delivery)
        }
    }

    /** Dispatches all newly recorded events since the last `drain()` call to matching registered consumers. */
    async drain(): Promise<number> {
        const pending = this.#published.slice(this.#dispatchedCount)
        this.#dispatchedCount = this.#published.length
        for (const entry of pending) {
            await this.dispatch(entry.envelope)
        }
        return pending.length
    }

    /** Clears all recorded events and resets the dispatch cursor. */
    clear(): void {
        this.#published.length = 0
        this.#dispatchedCount = 0
    }
}

/** Creates a fresh in-memory `MemoryBus` for tests. */
export const createMemoryBus = (): MemoryBus => new MemoryBus()

/** Global NestJS module providing `MemoryBus` under the `BUS` token. */
export const busTestingModule = (bus: MemoryBus = createMemoryBus()): DynamicModule => {
    class BusTestingModule {
        readonly kind = "bus-testing"
    }
    Module({})(BusTestingModule)
    return {
        module: BusTestingModule,
        global: true,
        providers: [{ provide: BUS, useValue: bus }],
        exports: [BUS],
    }
}

/** Factory passed to `verifyTransportAdapterContract` returning a fresh connected adapter per scenario. */
export type TransportAdapterContractFactory = () => Promise<MessageTransportAdapter> | MessageTransportAdapter

const contractEnvelope = (id: string, topic: string): DomainEventEnvelope => ({
    id,
    topic,
    version: 1,
    payload: { id },
    dedupeKey: `contract:${id}`,
    correlationId: `corr:${id}`,
    occurredAt: "2026-01-01T00:00:00.000Z",
})

const waitForCondition = async (check: () => boolean, timeoutMs = 1_000): Promise<void> => {
    const deadline = Date.now() + timeoutMs
    while (!check()) {
        if (Date.now() > deadline) {
            throw new Error("Timed out waiting for transport adapter contract condition")
        }
        await new Promise((resolve) => setTimeout(resolve, 10))
    }
}

/** Verifies that a relay hears how each consumer left an event, and that an event sent again reaches one consumer alone. */
const verifyReports = async (createAdapter: TransportAdapterContractFactory): Promise<void> => {
    const adapter = await createAdapter()
    await adapter.connect?.()
    const reports: string[] = []
    const handled: string[] = []
    await adapter.hearReports("contract-sender", ({ eventId, consumer, outcome }) => {
        reports.push(`${eventId} ${consumer} ${outcome}`)
        return Promise.resolve()
    })
    for (const name of ["contract-report-one", "contract-report-two"]) {
        await adapter.subscribe("contract.report", name, ({ envelope }) => {
            handled.push(`${envelope.id} ${name}`)
            return Promise.resolve()
        })
    }
    await adapter.publishBatch([contractEnvelope("c-report", "contract.report")])
    await waitForCondition(() => reports.length === 2)
    assert.deepEqual(reports.sort(), ["c-report contract-report-one handled", "c-report contract-report-two handled"])
    await adapter.sendAgain({ envelope: contractEnvelope("c-report", "contract.report"), consumer: "contract-report-two", send: 2, resumeCount: 0 })
    await waitForCondition(() => reports.length === 3)
    assert.deepEqual([handled.length, handled[2]], [3, "c-report contract-report-two"])
    await adapter.close?.()
}

/**
 * Verifies the transport-agnostic zero-message-loss contract against any `MessageTransportAdapter`
 * (EventEmitter, NATS JetStream, Kafka, RabbitMQ, Redis Streams, or custom).
 */
export const verifyTransportAdapterContract = async (createAdapter: TransportAdapterContractFactory): Promise<void> => {
    // 1. Happy path: publish, deliver, explicit ack, unsubscribe, and close.
    {
        const adapter = await createAdapter()
        await adapter.connect?.()
        const registry = new BusConsumerRegistry(adapter)
        const received: string[] = []
        const sub = await registry.register({
            name: "contract-happy",
            topic: "contract.happy",
            handle: async (delivery) => {
                received.push(delivery.envelope.id)
                await delivery.ack()
            },
        })

        await adapter.publishBatch([contractEnvelope("c-1", "contract.happy")])
        await waitForCondition(() => received.includes("c-1"))
        assert.deepEqual(received, ["c-1"])

        await sub.unsubscribe()
        await registry.onModuleDestroy()
        await adapter.close?.()
    }

    // 2. Survival & no message loss on unhandled throw: consumer loop survives and handles subsequent messages.
    {
        const adapter = await createAdapter()
        await adapter.connect?.()
        const registry = new BusConsumerRegistry(adapter)
        const seen: string[] = []
        await registry.register({
            name: "contract-throw",
            topic: "contract.throw",
            handle: async (delivery) => {
                seen.push(delivery.envelope.id)
                if (delivery.envelope.id === "c-fail") {
                    throw new Error("transient failure")
                }
                await delivery.ack()
            },
        })

        await adapter.publishBatch([contractEnvelope("c-fail", "contract.throw")]).catch(() => undefined)
        await adapter.publishBatch([contractEnvelope("c-ok", "contract.throw")])
        await waitForCondition(() => seen.includes("c-ok"))
        assert.ok(seen.includes("c-fail"))
        assert.ok(seen.includes("c-ok"))

        await registry.onModuleDestroy()
        await adapter.close?.()
    }

    // 3. Explicit nack(true) followed by rethrow never crashes settlement and leaves loop operational.
    {
        const adapter = await createAdapter()
        await adapter.connect?.()
        const registry = new BusConsumerRegistry(adapter)
        const seen: string[] = []
        await registry.register({
            name: "contract-nack",
            topic: "contract.nack",
            handle: async (delivery) => {
                seen.push(delivery.envelope.id)
                if (delivery.envelope.id === "c-nack") {
                    await delivery.nack(true)
                    throw new Error("nack and rethrow")
                }
                await delivery.ack()
            },
        })

        await adapter.publishBatch([contractEnvelope("c-nack", "contract.nack")]).catch(() => undefined)
        await adapter.publishBatch([contractEnvelope("c-after-nack", "contract.nack")])
        await waitForCondition(() => seen.includes("c-after-nack"))
        assert.ok(seen.includes("c-after-nack"))

        await registry.onModuleDestroy()
        await adapter.close?.()
    }

    // 4. Reports, and an event sent again to one consumer.
    await verifyReports(createAdapter)
}
