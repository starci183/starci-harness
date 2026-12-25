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
- `OutboxRelayService` — drains pending rows from `BusStorePort`, publishes via the transport adapter, marks them sent, and supports immediate post-commit `nudge()` plus bounded timer polling. `probe()` resolves while the transport can send and deliver, else rejects: register it with the readiness of a process that relays or consumes. An `outboxOnly` process has no relay and stays ready.
- `InboxDeduplicator` — wraps `BusStorePort.claimInbox(tx, consumer, dedupeKey)` for idempotent consumer execution.
- `EventEmitterTransportAdapter` — in-process transport over `eventemitter2`.
- `NatsJetStreamTransportAdapter` — distributed transport over `nats` JetStream with an injectable connector for unit testing. A consumer name NATS refuses as a durable name (such as `reactor.orders.paid`) is mapped to a stable accepted one; an accepted name is used as it is. It reconnects without limit after an outage, waiting 0.5 seconds at first and 15 at most. A transport lost for good (`BUS_TRANSPORT_CLOSED`) calls `onClosed`; without one, whether `BusModule` or the app builds the adapter, it logs the reason and ends the process.

## When a consumer fails (NATS)

- **A pause that grows.** The event comes back to that consumer after 1 second, 10 seconds, 1 minute and 10 minutes (`EVENT_LADDER`). The events behind it go on meanwhile, so a consumer that holds a state compares a time or a version, never the order.
- **A failure that passes by itself** (`classifyFailure` of `@starci/nest-kit` says `transient`: a database that is away, a lock conflict) uses up no try. Its pause doubles from 1 second to 10 minutes.
- **After the fifth try the event is set aside**, with one alert: `alerts.raise({ eventId, topic, consumer, reason, ... })`, or one error line `bus.parked {...}` in the Nest log when the app gives no `alerts`. Setting it aside and "nobody was told yet" are one write; the message ends only once the alert is out, so a process that dies in between tells it later. The alert may then come twice, with the same `eventId`, `consumer` and `resumeCount`.
- **It is handed back** to that consumer alone, from its first try on: by the next process of another `build` when it subscribes (without `build`, every new process counts as one), or by `adapter.resume({ eventId, consumer? })`. `adapter.awaitingFix()` lists what waits.
- **`delivery.nack(false)`** still drops the event for good, without an alert.
- **Where it is kept.** A key-value bucket `<stream>_deliveries` of the same NATS, made at the first start. It holds one entry for each event that failed and is not over, with the envelope once it was set aside. A NATS that loses its data loses it too.
- **The in-process transport** has none of this: the relay hands a failed event out again on each round, and those behind it wait.

## When NATS is away

- **The relay** sends nothing while the connection is down. Committed events wait in the outbox and go out within a poll interval of the return, a batch per poll.
- **A subscriber** receives nothing, keeps its subscription and goes on from its durable cursor at the return. An event it had handled without its acknowledgement reaching the server is delivered again; the inbox skips it.
- **Delivery stays at least once.** An event whose acknowledgement was lost with the connection is sent again under the same message id. NATS drops the copy within the stream's duplicate window (2 minutes by default), and the inbox after that.
- **The log** of `BusModule` has one line for the loss and one for the return, and the same for a relay that fails and works again.
- **At start** a server that does not answer makes the start fail, so the platform tries again.

## Testing Subpath

Import in-memory test doubles from `@starci/bus/testing`:

- `createMemoryBus()` — records published events and dispatches them to subscribed consumers in-memory.
- `busTestingModule(bus?)` — global NestJS `DynamicModule` providing `MemoryBus` under `BUS`.
