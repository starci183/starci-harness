# Changelog

## 0.1.1 - 2026-12-17

- Require `@starci/common@1.0.4` and `@starci/nest-kit@0.2.7`.

## 0.1.0

- Add `defineEvent`, `BusError`, `BUS`, and `InjectBus`.
- Add `OutboxMessageBus`, `OutboxRelayService`, `InboxDeduplicator`, `BusConsumerRegistry`, and `BusModule.register` with `outboxOnly` support.
- Add `EventEmitterTransportAdapter` over `eventemitter2` and `NatsJetStreamTransportAdapter` over `nats`.
- Add `@starci/bus/testing` subpath with `createMemoryBus` and `busTestingModule`.
