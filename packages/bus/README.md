# @starci/bus

Transactional outbox, inbox deduplication, typed domain events, and pluggable `EventEmitter2` / NATS JetStream transports for a StarCi NestJS back end.

## Installation

```bash
npm install @starci/bus
```

## Public API

- `BUS` / `InjectBus()` — injection token and parameter decorator for the `MessageBus` port.
- `defineEvent({ topic, version, consumers, parse })` — defines a versioned, schema-validated event contract that names the consumers owed the event, with `create(payload, dedupeKey)` and `parse(raw)`.
- `BusError` / `BusErrorCode` / `BUS_ERROR_CODES` — coded domain errors extending `@starci/common`'s `DomainError`.
- `BusModule.register(options)` — registers the `MessageBus` writer and `InboxDeduplicator`. When `outboxOnly: true`, no relay or transport starts; when `outboxOnly: false` (default), `OutboxRelayService`, `BusConsumerRegistry`, and the configured `MessageTransportAdapter` (`event-emitter`, `nats`, or `custom`) start. A relay needs `sender`, the name of the service, and `store.owed`; `alerts`, `build` and `metrics` are options of the module.
- `databaseOwedEvents({ call })` — who is owed which event, over the functions of `migrations/`; the `owed` of a store.
- `OutboxRelayService` — drains pending rows from `BusStorePort`, publishes via the transport adapter, marks them sent, and supports immediate post-commit `nudge()` plus bounded timer polling. `probe()` resolves while the transport can send and deliver, else rejects: register it with the readiness of a process that relays or consumes. An `outboxOnly` process has no relay and stays ready. `awaitingFix()` lists what was set aside and `resume({ eventId, consumer? })` or `resume({ consumer })` hands it back.
- `InboxDeduplicator` — wraps `BusStorePort.claimInbox(tx, consumer, dedupeKey)` for idempotent consumer execution.
- `EventEmitterTransportAdapter` — in-process transport over `eventemitter2`.
- `NatsJetStreamTransportAdapter` — distributed transport over `nats` JetStream with an injectable connector for unit testing. A consumer name NATS refuses as a durable name (such as `reactor.orders.paid`) is mapped to a stable accepted one; an accepted name is used as it is. It reconnects without limit after an outage, waiting 0.5 seconds at first and 15 at most. A transport lost for good (`BUS_TRANSPORT_CLOSED`) calls `onClosed`; without one, whether `BusModule` or the app builds the adapter, it logs the reason and ends the process.

## Until every consumer has handled an event

- **Before it sends an event** the relay writes one row in `owed_events` for each consumer the contract names. The consumer's transport reports how it left the event, after the consumer's own commit, and the relay then deletes the row. So the table holds only what is under way or set aside.
- **Without a word** the event is sent again to that consumer alone after 15 minutes, then after 30 minutes, 1, 2 and 4 hours (`FOLLOW_WAITS_MS`), with the same id and dedupe key. Then it is set aside, with one alert `consumer-silent` (`bus.silent {...}` in the log) for all events that consumer is owed, and none for later ones while the silence lasts.
- **A report is not followed itself.** One that is lost makes the event come a second time; the inbox skips it, and the report is made again.
- **Over NATS** the reports lie in a stream of their own, `<stream>_reports`, one subject for each `sender`, and leave it once taken.
- **A consumer that set an event aside** says so; the relay sends nothing more until a person or a new build hands it back. A new build of the relay only asks: a consumer that still holds the event answers so and does not run it, and one whose NATS lost its data runs it.
- **After a restore from a backup** call `store.owed.close()` before the relay starts: it closes what was under way when the backup was made and lists it, without payloads.

### What the app brings

1. Each file of `migrations/` as a migration of every database whose outbox is relayed, with `@@schema@@` and `@@appRole@@` filled in. The relay refuses to start without it (`BUS_CONFIG_SCHEMA_OUTDATED`).
2. In its store: `owed: databaseOwedEvents({ call })`, where `call(name, parameters)` runs `select * from <schema>.<name>($1, ...)`; and `consumers` of the outbox row, written and read back. The relay refuses a row that names none (`BUS_NO_CONSUMER`): that row stays pending, `onFailing` is told of it once and `onError` at every pass, and the rows beside it are sent. It goes when it names its consumers or is taken out.
3. `consumers` in each `defineEvent`, by the names under which they subscribe, and `sender` for each relay.

`verifyOwedEventsContract(owed)` of `@starci/bus/testing` shows against the real database that the first two fit.

## Metrics

`metrics` of `BusModule`, or of the NATS adapter and the relay an app builds itself, takes a `BusMetrics`. Over NATS `settled` hears in the process of the consumer how each delivery ended (`done`, `retried`, `parked`, `dropped`), in how many seconds and, of a failed one, the cause. `state` gets, once at the start of a relay, the read of how many events each consumer is owed and how many are set aside. What it throws is reported by `onError` and changes no delivery.

## When a consumer fails

- **A pause that grows.** The event comes back to that consumer after 1 second, 10 seconds, 1 minute and 10 minutes (`EVENT_LADDER`). The events behind it go on meanwhile, so a consumer that holds a state compares a time or a version, never the order.
- **A failure that passes by itself** (`classifyFailure` of `@starci/nest-kit` says `transient`: a database that is away, a lock conflict) uses up no try. Its pause doubles from 1 second to 10 minutes.
- **After the fifth try the event is set aside**, with one alert: `alerts.raise({ eventId, topic, consumer, reason, ... })`, or one error line `bus.parked {...}` in the Nest log when the app gives no `alerts`. Setting it aside and "nobody was told yet" are one write; the message ends only once the alert is out, so a process that dies in between tells it later. The alert may then come twice, with the same `eventId`, `consumer` and `resumeCount`.
- **It is handed back** to that consumer alone, from its first try on: by the next process of another `build` when it subscribes (without `build`, every new process counts as one), or by `adapter.resume({ eventId, consumer? })`. `adapter.awaitingFix()` lists what waits.
- **`delivery.nack(false)`** still drops the event for good, without an alert.
- **Where it is kept.** Over NATS in a key-value bucket `<stream>_deliveries` of the same NATS, made at the first start. It holds one entry for each event that failed and is not over, with the envelope once it was set aside. A NATS that loses its data loses it too; the row in the outbox's database stays. In one process it is the row itself.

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
- `MemoryOwedEvents` — the `owed` of a store in memory.
- `verifyOwedEventsContract(owed)` and `verifyTransportAdapterContract(createAdapter)` — what a store and a transport of an app have to do.
