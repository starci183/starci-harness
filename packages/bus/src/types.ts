/** A typed domain event ready to be written into the transactional outbox. */
export interface TypedDomainEvent<TPayload extends object = Record<string, unknown>> {
    readonly topic: string
    readonly version: number
    readonly payload: TPayload
    readonly dedupeKey: string
}

/** Wire envelope persisted in the outbox and delivered across a transport. */
export interface DomainEventEnvelope<TPayload = unknown> {
    readonly id: string
    readonly topic: string
    readonly version: number
    readonly payload: TPayload
    readonly dedupeKey: string
    readonly correlationId: string
    readonly occurredAt: string
}

/** One delivered message handed to a consumer with explicit acknowledgement controls. */
export interface MessageDelivery<TPayload extends object = Record<string, unknown>> {
    readonly envelope: DomainEventEnvelope<TPayload>
    ack(): Promise<void>
    nack(requeue?: boolean): Promise<void>
}

/** A named consumer subscribed to a single event topic. */
export interface MessageConsumer<TPayload extends object = Record<string, unknown>> {
    readonly name: string
    readonly topic: string
    handle(delivery: MessageDelivery<TPayload>): Promise<void>
}

/** Handle returned when subscribing a consumer to a transport. */
export interface MessageSubscription {
    unsubscribe(): Promise<void>
}

/** Pluggable transport adapter used by `OutboxRelayService` and `BusConsumerRegistry`. */
export interface MessageTransportAdapter {
    connect?(): Promise<void>
    close?(): Promise<void>
    /** Resolves while the transport can send and deliver, else rejects with why. */
    probe?(): Promise<void>
    publishBatch(envelopes: readonly DomainEventEnvelope[]): Promise<void>
    subscribe(
        topic: string,
        consumerName: string,
        handler: (delivery: MessageDelivery) => Promise<void>,
    ): Promise<MessageSubscription>
}

/** Persistence row stored in the transactional outbox table. */
export interface BusOutboxRow {
    readonly id: string
    readonly topic: string
    readonly version: number
    readonly payload: unknown
    readonly dedupeKey: string
    readonly correlationId: string
    readonly occurredAt: string
}

/** Persistence port implemented by the host application for transactional outbox and inbox storage. */
export interface BusStorePort {
    writeOutbox(tx: unknown, row: BusOutboxRow): Promise<void>
    readPending(limit: number): Promise<readonly BusOutboxRow[]>
    markSent(ids: readonly string[]): Promise<void>
    claimInbox(tx: unknown, consumer: string, dedupeKey: string): Promise<boolean>
    withTransaction?<TResult>(work: (tx: unknown) => Promise<TResult>): Promise<TResult>
}

/** Configuration for the transport adapter used when `outboxOnly` is false. */
export type BusAdapterConfig =
    | { readonly kind: "event-emitter" }
    | {
        readonly kind: "nats"
        readonly servers: readonly string[]
        readonly stream?: string
        /** Replaces the default for a transport lost for good, which logs the reason and ends the process; the app must then stop reporting itself ready. */
        readonly onClosed?: (error: Error) => void
    }
    | { readonly kind: "custom"; readonly transport: MessageTransportAdapter }

/** Options accepted by `BusModule.register`. */
export interface BusModuleOptions {
    readonly isGlobal?: boolean
    readonly outboxOnly?: boolean
    readonly store: BusStorePort
    readonly adapter?: BusAdapterConfig
    readonly pollIntervalMs?: number
    readonly batchSize?: number
}

/** Primary port injected by domain services to publish typed events inside an active transaction. */
export interface MessageBus {
    publish<TPayload extends object>(event: TypedDomainEvent<TPayload>, tx: unknown, correlationId: string): Promise<void>
}
