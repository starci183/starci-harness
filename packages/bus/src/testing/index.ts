import { randomUUID } from "node:crypto"
import { Module } from "@nestjs/common"
import type { DynamicModule } from "@nestjs/common"
import { assertValidCorrelationId, assertValidDedupeKey, assertValidTopic, assertValidVersion } from "../events.ts"
import { BUS } from "../tokens.ts"
import type {
    DomainEventEnvelope,
    MessageBus,
    MessageConsumer,
    MessageDelivery,
    MessageSubscription,
    TypedDomainEvent,
} from "../types.ts"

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
