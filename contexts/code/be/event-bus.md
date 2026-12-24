---
slots: [be.transport.message, be.feature.reactors, be.events, be.platform.event-bus, be.domain.messages]
---
# Event bus

Decides how a fact travels when another context or a background process must react: a typed event class, written to the
transactional outbox by a domain service in its own transaction, relayed over `@starci/bus`, and consumed by a thin door
with inbox dedupe, retry, and dead-letter parking. When an event may exist at all is BE-DOMAIN-2; the in-transaction
publish is BE-PERSISTENCE-5; dedupe is idempotency.md; local read projections with zero cross-DB JOINs are
BE-PROJECTIONS-1 and BE-PERSISTENCE-11; contract evolution is BE-PERSISTENCE-15.

A reactor listens when another context announces a fact this context must remember or act on: it keeps a local copy or
triggers a projection recompute (BE-REACTORS-1, BE-REACTORS-3). Its consumer door is BE-EVENT-BUS-4, its claim
BE-IDEMPOTENCY-1, its composition BE-BACKGROUND-1, and that it never reaches into the other context BE-PERSISTENCE-11.

The bus is the reusable `@starci/bus` package ([packages/README.md](../../../packages/README.md)), composed through the
thin glue module `platform/event-bus` ([project/production.md](../../project/production.md) "Patterns"). `@starci/bus` ships two
transport adapters behind the same `EventBus` port and transactional outbox + inbox dedupe contract:

- **`EventEmitterTransportAdapter`** (over `eventemitter2`): for 1-Core `server` deployments (BE-BACKGROUND-1), where
  domains share one 24/7 process and committed outbox rows dispatch in-process after commit.
- **`NatsJetStreamTransportAdapter`** (over `nats`): for Microservices / multi-service deployments (BE-SERVICES-1), where
  committed outbox rows publish to durable NATS JetStream subjects and each consumer service holds its own durable
  subscription.

## BE-EVENT-BUS-2 An event is a typed class equal to its vendored contract
Events are classes in `be/src/modules/events/<service>/<event>.event.ts`, one per file named after the event (`order.placed` is
`order-placed.event.ts`), extending the platform `BaseEvent` with literal `static readonly eventName` and `static readonly version`,
a payload typed in the class, `create()` to build it and `parse()` to read a delivered payload back. Each class equals an entry of
`be/contracts/<service>/events.json` at the same name and version, emitted by `starci app emit`, and every entry has its class.

Why: the class is what publisher and consumer compile against and the contract is what another service pins; two sources of truth
drift unless a check holds them equal.

Enforced by: R151 BE_EVENT_CLASS_CONTRACT, R166 HFS_EVENT_CONTRACT.

## BE-EVENT-BUS-3 Publish through `@starci/bus` in the domain transaction via the transactional outbox
`eventBus.publish(event, manager, correlationId)` is called only in `modules/domain`, with the manager of the transaction that makes
the change. It writes the envelope to the connection's transactional outbox table on that transaction's connection, so the
outbox row commits or rolls back with the domain change. The `@starci/bus` outbox relay then dispatches committed envelopes
through the configured transport adapter (`EventEmitterTransportAdapter` in 1-Core `server` deployments;
`NatsJetStreamTransportAdapter` over the declared `nats` backing service in multi-service deployments).

Only `platform/event-bus` imports `@starci/bus` (BE-INFRA-1), parsing settings and registering `BusModule.register` /
`registerAsync`; no app file imports `nats` or back-end `eventemitter2` directly, and no app writes its own outbox relay.
Unit specs use the recording fake from `@starci/bus/testing`. Jobs never ride on the event bus: they stay on BullMQ
(BE-QUEUES-1).

The correlation id (BE-LOGGING-4) is validated before write and authoritative in the outbound metadata. A delivery whose metadata is
absent may derive its root id from a bounded, safe event id only when the envelope has the basic shape, and is promoted to explicit
metadata before execution, retry or dead letter; present malformed metadata is rejected.

Why: a transactional outbox guarantees that a rolled-back change never emits and a committed one is never lost, while
swapping `EventEmitterTransportAdapter` for `NatsJetStreamTransportAdapter` moves a product from 1-Core to Microservices
without changing domain code.

Enforced by: R152 BE_OUTBOX_WRITE_TX, R90 BE_INFRA_OWNER, R334 BE_PERSISTENCE_NO_RAW_SQL, R258 DB_PGMQ_DECLARED.

## BE-EVENT-BUS-4 A consumer is a thin door; delivery is at least once with inbox dedupe, retry, and dead letter
A consumer is `transport/message/<event>.consumer.ts` implementing `EventConsumer<E>` with `readonly event = <Event>Event`;
`handle(delivery)` dispatches one command forwarding `delivery.eventId` and `delivery.correlationId`. The service the command reaches
claims `(delivery.consumer, delivery.dedupeKey)` in the inbox first inside its own transaction (BE-IDEMPOTENCY-1) and
updates only its own context's tables or local read projections (zero cross-DB JOINs; BE-PROJECTIONS-1, BE-PERSISTENCE-11).
A transient throw (`classifyFailure` of `@starci/nest-kit`, BE-RESILIENCE-2) leaves the message for redelivery; a failure a
retry cannot fix (input, code or config, its class prefixed to the reason), or a message past the consumer's attempts, moves
to the consumer's dead-letter store, which a person reads and requeues through `eventBus.deadLetters(queue, limit)` and
`eventBus.requeue(queue, id)` from a cli command or the app's stopped-work page, and which raises the same ONE item for a
person as a job's dead letter (BE-JOBS-7, `FlowAlerts`). The retry budget fits the consumer's side effects. The consumer
loop, dedupe key and dead letter are BE-EVENT-BUS-6.

Why: delivery repeats and fails; a thin door keeps the decision in the domain, inbox dedupe makes redelivery idempotent,
and a dead letter keeps a poison message from blocking other consumers.

Enforced by: R153 BE_EVENT_CONSUMER_SHAPE, R80 BE_INBOX_DEDUPE_MISSING.

## BE-REACTORS-1 A reactor is a consumer plus plain CQRS
`features/reactors/<reactor>/` holds `transport/message/<event>.consumer.ts`, `<reactor>-message.module.ts` and an `application/` of
plain CQRS. The consumer maps the delivery and dispatches one command forwarding `delivery.eventId`; the domain service of the
reactor's own context does the work in one transaction. Everything it needs from the other context arrives in the event.

Why: delivery is at least once; the reactor stays a door and the decision stays in the domain.

Enforced by: R153 BE_EVENT_CONSUMER_SHAPE, R203 BE_FEATURE_THIN, R156 BE_KIND_ISOLATION.

## BE-REACTORS-3 The local copy lives in the reactor's own context and is replayable
The copy is a table of the context that owns the reactor, on its connection, written by a domain service of that context. The write
is an idempotent upsert keyed by the aggregate id and guarded by the event version or id, so replaying the stream from the start
rebuilds the same rows and a duplicate delivery changes nothing.

Why: a copy that cannot be rebuilt is a second source of truth.

Enforced by: R152 BE_OUTBOX_WRITE_TX, R80 BE_INBOX_DEDUPE_MISSING.

## BE-EVENT-BUS-5 A declared event bus is proven on the test world
An app declaring `event-bus` has tests titled `event-bus/<scenario>: ...` for each scenario of `ruleParams.be.patternScenarios`,
in integration specs on the local stack: the message exists exactly when the change commits,
nothing is sent for a rollback, a failing consumer is retried then buried, and a redelivery changes nothing twice.

Why: delivery behaviour is invisible to a linter; a run against the real db service (and NATS when declared) is the only proof.

Enforced by: R155 BE_PATTERN_SPEC_MISSING (and BE_PROOF_LANE_MISSING when no integration spec exists).

## BE-EVENT-BUS-6 Dual-adapter fan-out, business-key inbox dedupe, and per-consumer dead letters

- **Fan-out by adapter:**
  - In a 1-Core `server` deployment (`EventEmitterTransportAdapter`), `@starci/bus` fans out each committed outbox envelope
    in-process to every registered consumer subscribed to the event's name.
  - In a multi-service deployment (`NatsJetStreamTransportAdapter`), `@starci/bus` publishes each committed outbox envelope
    once to its NATS JetStream subject, and each consumer binds its own durable subscription under its consumer name (a name
    NATS refuses is mapped to a stable accepted one), so every consumer keeps an independent cursor and ack state.
  - A NATS outage of any length is waited out: `@starci/bus` reconnects without limit, logs the loss and the return, and keeps
    committed events in the outbox. A subscriber receives nothing meanwhile and goes on from its durable cursor; what it had
    not acknowledged is delivered again and the inbox skips it.
  - A process that relays or consumes registers `OutboxRelayService` (its `probe()`) as a required probe of its readiness; one
    that only writes the outbox does not, since an outage does not stop it.
  - A transport lost for good (`BUS_TRANSPORT_CLOSED`) ends the process, so the platform starts it again; an app that sets its
    own `onClosed` stops being ready instead.
  - Subscriptions are declared statically with literal constants (`subscribe(CONSUMER, consumer, { maxDeliveries })`).
- **Inbox dedupe on a business key:** every event payload carries `dedupeKey`, the business identity of the fact (an order
  id, a receipt id), stable across redelivery and replay. The service the consumer's command reaches claims
  `(delivery.consumer, delivery.dedupeKey)` in the inbox in the transaction of its effect (BE-IDEMPOTENCY-1), so a
  redelivery changes nothing twice. Cross-context reads come from local read projections populated by these consumers, never
  from cross-DB JOINs (BE-PROJECTIONS-1, BE-PERSISTENCE-11, BE-PERSISTENCE-29).
- **Relay and consumer loop:** composed in the `worker` app (or a `server` app declaring the message/event-bus transport;
  BE-BACKGROUND-1), started at application bootstrap and stopped cleanly at shutdown. A handled message is acknowledged; a
  transient throw leaves it for redelivery; a failure a retry cannot fix (`classifyFailure` of `@starci/nest-kit`: input,
  code or config, the reason its class), a message delivered more than the consumer's `maxDeliveries` (default 5), or one
  with a malformed envelope or dedupe key, moves to the consumer's dead-letter store, logged with the event and the consumer
  and raised as ONE item for a person (BE-JOBS-7). A person reads and replays it through `eventBus.deadLetters(queue, limit)`
  and `eventBus.requeue(queue, id)`.
- **Unordered delivery:** two events of one aggregate may arrive in either order and either may repeat, so a reactor reads
  the current state it acts on instead of trusting the order of events.

Why: one `@starci/bus` contract over transactional outbox + inbox dedupe lets a product start on a 1-Core `server`
(`EventEmitterTransportAdapter`) and scale out to Microservices (`NatsJetStreamTransportAdapter`) with zero domain changes;
a business key survives replays a transport message id does not; a poison message parked per consumer blocks no other
consumer.

Enforced by: R336 BE_EVENT_BUS_SHAPE, R80 BE_INBOX_DEDUPE_MISSING, R90 BE_INFRA_OWNER.
