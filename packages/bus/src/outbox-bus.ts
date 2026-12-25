import { randomUUID } from "node:crypto"
import { BUS_ERROR_CODES, BusError } from "./errors.ts"
import { assertValidConsumers, assertValidCorrelationId, assertValidDedupeKey, assertValidTopic, assertValidVersion } from "./events.ts"
import type { BusOutboxRow, BusStorePort, MessageBus, TypedDomainEvent } from "./types.ts"

/** Options for `OutboxMessageBus`. */
export interface OutboxMessageBusOptions {
    readonly now?: () => Date
    readonly idGenerator?: () => string
}

/** `MessageBus` implementation that persists typed domain events into the transactional outbox. */
export class OutboxMessageBus implements MessageBus {
    readonly #store: BusStorePort
    readonly #now: () => Date
    readonly #idGenerator: () => string

    constructor(store: BusStorePort, options: OutboxMessageBusOptions = {}) {
        this.#store = store
        this.#now = options.now ?? (() => new Date())
        this.#idGenerator = options.idGenerator ?? randomUUID
    }

    async publish<TPayload extends object>(event: TypedDomainEvent<TPayload>, tx: unknown, correlationId: string): Promise<void> {
        if (tx === null || tx === undefined) {
            throw new BusError(BUS_ERROR_CODES.TransactionRequired, { params: { operation: "publish", topic: event.topic } })
        }
        const topic = assertValidTopic(event.topic)
        const version = assertValidVersion(event.version)
        const consumers = assertValidConsumers(topic, event.consumers)
        const dedupeKey = assertValidDedupeKey(event.dedupeKey)
        const validCorrelationId = assertValidCorrelationId(correlationId)

        const row: BusOutboxRow = {
            id: this.#idGenerator(),
            topic,
            version,
            payload: event.payload,
            dedupeKey,
            correlationId: validCorrelationId,
            occurredAt: this.#now().toISOString(),
            consumers,
        }

        try {
            await this.#store.writeOutbox(tx, row)
        } catch (cause) {
            if (cause instanceof BusError) throw cause
            throw new BusError(BUS_ERROR_CODES.StoreFailed, { params: { operation: "writeOutbox", topic }, cause })
        }
    }
}
