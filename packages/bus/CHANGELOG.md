# Changelog

## 0.1.0

- Add `defineEvent`, `BusError`, `BUS`, and `InjectBus`.
- Add `OutboxMessageBus`, `OutboxRelayService`, `InboxDeduplicator`, `BusConsumerRegistry`, and `BusModule.register` with `outboxOnly` support.
- Add `EventEmitterTransportAdapter` over `eventemitter2` and `NatsJetStreamTransportAdapter` over `nats`.
- Add `@starci/bus/testing` subpath with `createMemoryBus` and `busTestingModule`.
