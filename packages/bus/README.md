# @starci/bus

Transactional outbox, inbox deduplication, typed domain events, and pluggable `EventEmitter2` / NATS JetStream transports for a StarCi NestJS back end.

## Installation

```bash
npm install @starci/bus
```

## Public API

- `BUS` / `InjectBus()` — injection token and parameter decorator for the `MessageBus` port.
- `defineEvent({ topic, version, parse })` — defines a versioned, schema-validated event contract with `create(payload, dedupeKey)` and `parse(raw)`.
- `BusError` / `BusErrorCode` / `BUS_ERROR_CODES` — coded domain errors extending `@starci/common`'s `DomainError`.
- `BusModule.register(options)` — registers the `MessageBus` writer and `InboxDeduplicator`. When `outboxOnly: true`, no relay or transport starts; when `outboxOnly: false` (default), `OutboxRelayService`, `BusConsumerRegistry`, and the configured `MessageTransportAdapter` (`event-emitter`, `nats`, or `custom`) start.
- `OutboxRelayService` — drains pending rows from `BusStorePort`, publishes via the transport adapter, marks them sent, and supports immediate post-commit `nudge()` plus bounded timer polling.
- `InboxDeduplicator` — wraps `BusStorePort.claimInbox(tx, consumer, dedupeKey)` for idempotent consumer execution.
- `EventEmitterTransportAdapter` — in-process transport over `eventemitter2`.
- `NatsJetStreamTransportAdapter` — distributed transport over `nats` JetStream with an injectable connector for unit testing. A consumer name NATS refuses as a durable name (such as `reactor.orders.paid`) is mapped to a stable accepted one; an accepted name is used as it is. It reconnects without limit after an outage. A transport lost for good (`BUS_TRANSPORT_CLOSED`) calls `onClosed`; without one, whether `BusModule` or the app builds the adapter, it logs the reason and ends the process.

## Testing Subpath

Import in-memory test doubles from `@starci/bus/testing`:

- `createMemoryBus()` — records published events and dispatches them to subscribed consumers in-memory.
- `busTestingModule(bus?)` — global NestJS `DynamicModule` providing `MemoryBus` under `BUS`.
