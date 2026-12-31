import type { FailureClass } from "@starci/nest-kit"
import type { OwedEvents } from "./owed-events.ts"

/** A typed domain event ready to be written into the transactional outbox. */
export interface TypedDomainEvent<TPayload extends object = Record<string, unknown>> {
    readonly topic: string
    readonly version: number
    /** The consumers its contract names. */
    readonly consumers: readonly string[]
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
    /** Makes the consumers of what this relay sends report to it under `sender`, and hands each report to `hear`; one it rejects comes again. */
    hearReports(sender: string, hear: (report: DeliveryReport) => Promise<void>): Promise<void>
    /** Sends an event again, to one consumer alone. */
    sendAgain(event: RepeatedEvent): Promise<void>
}

/** How a consumer left an event: `parked` when it set it aside and told of it itself, `failed` when somebody else has to say when it gets it again. */
export type DeliveryOutcome = "handled" | "dropped" | "parked" | "failed"

/** What a consumer reports of an event to the relay that sent it. A report that is lost only makes the event come a second time, which the inbox skips. */
export interface DeliveryReport {
    readonly eventId: string
    readonly consumer: string
    readonly outcome: DeliveryOutcome
    /** Why it was set aside or failed. */
    readonly failureClass?: FailureClass | undefined
    readonly reason?: string | undefined
    /** How many times the consumer was handed it back. */
    readonly resumeCount?: number | undefined
}

/** An event that is sent again to one consumer. */
export interface RepeatedEvent {
    readonly envelope: DomainEventEnvelope
    readonly consumer: string
    /** How often it was sent since the consumer was last heard, this one included. */
    readonly send: number
    /** How many times it was handed back. */
    readonly resumeCount: number
}

/** The one alert of an event a consumer failed on for the last time. */
export interface ParkedEventAlert {
    readonly kind: "event-parked"
    readonly eventId: string
    readonly topic: string
    readonly consumer: string
    readonly failureClass: FailureClass
    /** Why it failed. */
    readonly reason: string
    readonly correlationId: string
    /** The payload, for the ids an app shows. */
    readonly payload: object
    /** The try it failed on. */
    readonly attempt: number
    /** How many times it was handed back before. */
    readonly resumeCount: number
    /** The build it failed under. */
    readonly build: string
    /** What a person may do. */
    readonly action: "resume"
}

/** The one alert of a consumer that was not heard of any event it is owed: nobody runs it, or its name is not the one it subscribes under. The events that follow raise no other. */
export interface SilentConsumerAlert {
    readonly kind: "consumer-silent"
    readonly consumer: string
    /** How many events were set aside with this alert. */
    readonly events: number
    /** The oldest of them. */
    readonly eventId: string
    readonly topic: string
    readonly correlationId: string
    /** When the oldest was sent first. */
    readonly since: Date
    /** What a person may do once the consumer runs. */
    readonly action: "resume"
}

/** What an app is told of. */
export type EventAlert = ParkedEventAlert | SilentConsumerAlert

/** Whom to tell when an event was set aside: the app gives it. */
export interface EventAlerts {
    /**
     * Tells of what was set aside. It is called until it has returned once, so a process that dies in between makes it come twice: the same `eventId`, `consumer` and `resumeCount`
     * are one alert, and the second call must do no harm.
     */
    raise(alert: EventAlert): Promise<void>
}

/** How one delivery of an event to a consumer ended. */
export interface BusRun {
    /** The topic of the event. */
    readonly event: string
    readonly consumer: string
    /** Handled; failed and will come again; set aside; or ended for good by its consumer. */
    readonly outcome: "done" | "retried" | "parked" | "dropped"
    readonly seconds: number
    readonly correlationId?: string | null | undefined
    /** Why it failed. */
    readonly cause?: unknown
}

/** How one consumer stands with the events of this outbox. */
export interface BusConsumerState {
    readonly consumer: string
    /** Sent or about to be, and not handled yet. */
    readonly pending: number
    /** Set aside until somebody, or a new build, hands them back. */
    readonly parked: number
}

/** Whom to tell how the deliveries go, for the metrics of an app: `@starci/monitor/bus` is one. What it throws is reported and changes no delivery. */
export interface BusMetrics {
    /** Called over NATS, in the process of the consumer, once for each delivery that ended. */
    settled(run: BusRun): void
    /** Called once when a relay starts, with the read of the consumers its outbox owes events. The read rejects while the database is away. */
    state(read: () => Promise<readonly BusConsumerState[]>): void
}

/** An event set aside until somebody, or a new build, hands it back. */
export interface ParkedEvent {
    readonly eventId: string
    readonly topic: string
    readonly consumer: string
    /** Null when the consumer was never heard. */
    readonly failureClass: FailureClass | null
    /** Why it failed. */
    readonly reason: string
    readonly parkedAt: Date
    /** The build it failed under. */
    readonly parkedBuild: string
    /** How many times it was handed back before. */
    readonly resumeCount: number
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
    /** The consumers that are owed it, kept beside the event; the relay refuses a row that names none, and sends the others. */
    readonly consumers: readonly string[]
}

/** Persistence port implemented by the host application for transactional outbox and inbox storage. */
export interface BusStorePort {
    writeOutbox(tx: unknown, row: BusOutboxRow): Promise<void>
    readPending(limit: number): Promise<readonly BusOutboxRow[]>
    markSent(ids: readonly string[]): Promise<void>
    claimInbox(tx: unknown, consumer: string, dedupeKey: string): Promise<boolean>
    withTransaction?<TResult>(work: (tx: unknown) => Promise<TResult>): Promise<TResult>
    /** Which consumer is owed which event: `databaseOwedEvents` over the migrations of this package. A process that only writes the outbox needs none. */
    readonly owed?: OwedEvents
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
    /** The name of the service whose outbox this is, its own among the services on one transport: the consumers report to it. Needed unless `outboxOnly`. */
    readonly sender?: string
    /** Whom to tell of an event that was set aside; without it the log. */
    readonly alerts?: EventAlerts
    /** The build this process runs: an event another build set aside is handed back at the start. Without it every new process counts as another build. */
    readonly build?: string
    /** Whom to tell how the deliveries go. */
    readonly metrics?: BusMetrics
    readonly pollIntervalMs?: number
    readonly batchSize?: number
}

/** Primary port injected by domain services to publish typed events inside an active transaction. */
export interface MessageBus {
    publish<TPayload extends object>(event: TypedDomainEvent<TPayload>, tx: unknown, correlationId: string): Promise<void>
}
