# Changelog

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
