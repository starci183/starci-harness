# Changelog

## 0.2.2 - 2026-12-26

- Require `@starci/nest-kit@0.2.10`. App follow-up: none of its own; the one of `@starci/nest-kit` 0.2.10 applies.

## 0.2.1 - 2026-12-26

- Require `@starci/nest-kit@0.2.9`. 0.2.0 was never published to npm: take 0.2.1, with everything under 0.2.0. App follow-up: the one of 0.2.0.

## 0.2.0 - 2026-12-25

- Fixed: an event that NATS had taken and lost again, or that was sent while nothing was subscribed yet, never reached its consumer, and nobody was told. The relay now follows each event until every consumer its contract names has said that it handled it, and sends it again to the one that has not.
- Breaking: `defineEvent` needs `consumers`, the names of all that have to handle the event; it and `publish` refuse none (`BUS_NO_CONSUMER`).
- Breaking: a relay needs the tables and functions of `migrations/0001_owed_events.sql` in the database of its outbox, `owed` in its `BusStorePort` (`databaseOwedEvents`) and `sender`, the name of its service. It refuses to start without them.
- Breaking: `BusOutboxRow` has `consumers`, which the store keeps beside the event.
- Breaking: `MessageTransportAdapter` has `hearReports` and `sendAgain`; `verifyTransportAdapterContract` holds a transport of an app to them.
- Breaking: `alerts` and `build` are options of `BusModule`, no longer of its NATS adapter config, and `EventAlerts.raise` also gets `consumer-silent`, one alert for a consumer that was not heard for about eight hours.
- Changed: in one process (`EventEmitterTransportAdapter`) a failed event no longer holds up those behind it. It comes back to the consumer that failed after the same pauses as over NATS, and is set aside with one alert after its fifth try.
- New: `OutboxRelayService.awaitingFix()` and `resume(...)`; `owed.close()` for a restore from a backup; `MemoryOwedEvents` and `verifyOwedEventsContract` in `@starci/bus/testing`; over NATS a stream `<stream>_reports`.
- New: `metrics`, a `BusMetrics` that hears how each delivery over NATS ended and reads how many events each consumer is owed or has set aside.
- App follow-up: add the migration to each database whose outbox is relayed and raise the package in the same change, migrate first; name the `consumers` in every event contract; keep `consumers` in the outbox row; give the store its `owed` and each relay its `sender`. Consumers of an older build report nothing, so raise every service on one NATS together: until then their events come again every 15 minutes and more, which the inbox skips.

## 0.1.6 - 2026-12-25

- Fixed: over NATS an event a consumer failed on came back at once and without a limit, thousands of times in a few seconds while a database was away. It now comes back after a growing pause (1 second, 10 seconds, 1 minute, 10 minutes), and the events behind it go on.
- New: after its fifth try an event is set aside with one alert, by `alerts` of the NATS adapter or its config, else by one error line `bus.parked {...}` in the Nest log. Before, it was tried for ever and nobody was told. A failure that passes by itself (`classifyFailure` says `transient`) uses up no try and is never set aside.
- New: an event that was set aside is handed back to its consumer alone, by the next process of another `build` when it subscribes (without `build`, by every new process) or by `NatsJetStreamTransportAdapter.resume({ eventId, consumer? })`; `awaitingFix()` lists what waits.
- New: a key-value bucket `<stream>_deliveries` in the same NATS, made at the first start, holds the events that failed and are not over. When it cannot be opened, `onError` is called and a failed event waits 5 to 15 seconds for each next try, without a limit.
- Changed: `delivery.nack(true)` takes effect when the handler has ended, since only what it throws says whether the failure passes. `BusModule` logs every delivery that failed over NATS.
- Changed: an event that failed can arrive minutes, and one that was set aside days after a newer one. A consumer that holds a state compares a time or a version.
- App follow-up: none in code. Read each consumer that holds a state for the last point, and give the NATS user of the app the right to make the bucket when its rights are narrowed.

## 0.1.5 - 2026-12-24

- Require `@starci/nest-kit@0.2.8`.
- New: an outage is visible. `BusModule` logs the loss of the NATS connection, its return, and a relay that starts to fail or works again, once each; before, relay errors went nowhere. An adapter built by hand takes `onConnection`, a relay `onFailing` and `onRecovered`.
- New: `OutboxRelayService.probe()` for the readiness of a process that relays or consumes: it rejects with `BUS_TRANSPORT_NOT_CONNECTED` during an outage and with `BUS_TRANSPORT_CLOSED` once the transport is lost for good. A custom transport may implement `probe()`.
- Changed: reconnect attempts back off from 0.5 to 15 seconds instead of one every 2 seconds, and a server that vanished without closing the connection is noticed within a minute instead of several.
- Changed: nothing is handed to the client while the connection is down (`BUS_TRANSPORT_NOT_CONNECTED`), so it holds no requests of its own to send at the return beside the outbox.

## 0.1.4 - 2026-12-23

- Changed: a `NatsJetStreamTransportAdapter` an app builds itself now also logs the reason and ends the process when its transport is lost for good and no `onClosed` is given. Before, only `BusModule` did, and such an app stayed up and received nothing. An `onClosed` of the app still replaces the default; a spec whose fake consumer ends by itself passes one.

## 0.1.3 - 2026-12-23

- Fixed: a NATS outage of about 20 seconds or more stopped every consumer and the relay for good while the process stayed up. The client now reconnects without limit and the consumers go on where they stood; events written meanwhile wait in the outbox.
- New: when the transport can deliver nothing more (the connection closed for good, or a consumer ended because its stream or durable is gone), `NatsJetStreamTransportAdapter` calls `onClosed` once with `BUS_TRANSPORT_CLOSED`. `BusModule` logs it and ends the process: SIGTERM, so that shutdown hooks run, then exit code 1 after 10 seconds at most. The NATS adapter config takes its own `onClosed` instead. An app that builds the adapter itself passes `onClosed`; without it nothing reports the loss.

## 0.1.2 - 2026-12-23

- Fixed: `NatsJetStreamTransportAdapter` subscribes a consumer whose name NATS refuses as a durable name (a dot, white space, `*`, `>`, `/`, `\`, or more than 255 bytes; `reactor.orders.paid`). Such a name now becomes `reactor_orders_paid-<32 hex of its SHA-256>`: stable, and different for names that read alike. Before, `subscribe` failed with `BUS_TRANSPORT_SUBSCRIBE_FAILED`.
- Existing durables keep their names: a name NATS accepts is passed on unchanged, so its consumer resumes where it stood. No durable can exist under a refused name, so nothing is renamed. An app that mapped its dotted names itself keeps its durables while it keeps that mapping; dropping it starts new durables from the beginning of the stream, and the inbox skips what was handled.

## 0.1.1 - 2026-12-17

- Require `@starci/common@1.0.4` and `@starci/nest-kit@0.2.7`.

## 0.1.0

- Add `defineEvent`, `BusError`, `BUS`, and `InjectBus`.
- Add `OutboxMessageBus`, `OutboxRelayService`, `InboxDeduplicator`, `BusConsumerRegistry`, and `BusModule.register` with `outboxOnly` support.
- Add `EventEmitterTransportAdapter` over `eventemitter2` and `NatsJetStreamTransportAdapter` over `nats`.
- Add `@starci/bus/testing` subpath with `createMemoryBus` and `busTestingModule`.
