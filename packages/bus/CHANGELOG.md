# Changelog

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
