export { BUS, BUS_TRANSPORT, InjectBus } from "./tokens.ts"
export { BUS_ERROR_CODES, BUS_ERROR_KINDS, BusError } from "./errors.ts"
export type { BusErrorCode, BusErrorKind, BusErrorOptions } from "./errors.ts"
export { assertValidCorrelationId, assertValidDedupeKey, assertValidTopic, assertValidVersion, defineEvent } from "./events.ts"
export type { EventDefinition, EventSpec } from "./events.ts"
export type {
    BusAdapterConfig,
    BusModuleOptions,
    BusOutboxRow,
    BusStorePort,
    DomainEventEnvelope,
    MessageBus,
    MessageConsumer,
    MessageDelivery,
    MessageSubscription,
    MessageTransportAdapter,
    TypedDomainEvent,
} from "./types.ts"
export { OutboxMessageBus } from "./outbox-bus.ts"
export type { OutboxMessageBusOptions } from "./outbox-bus.ts"
export { InboxDeduplicator } from "./inbox-deduplicator.ts"
export type { InboxRunResult } from "./inbox-deduplicator.ts"
export { EventEmitterTransportAdapter } from "./adapters/event-emitter.adapter.ts"
export type { EventEmitterAdapterOptions } from "./adapters/event-emitter.adapter.ts"
export { NatsJetStreamTransportAdapter } from "./adapters/nats-jetstream.adapter.ts"
export type {
    NatsConnectFn,
    NatsConnectionLike,
    NatsConsumerLike,
    NatsJetStreamAdapterOptions,
    NatsJetStreamLike,
    NatsMessageLike,
    NatsSubscriptionLike,
} from "./adapters/nats-jetstream.adapter.ts"
export { DEFAULT_BATCH_SIZE, DEFAULT_POLL_INTERVAL_MS, OutboxRelayService } from "./outbox-relay.service.ts"
export type { OutboxRelayOptions } from "./outbox-relay.service.ts"
export { BusConsumerRegistry, runManagedDelivery } from "./consumer-registry.ts"
export { BusModule } from "./bus.module.ts"
