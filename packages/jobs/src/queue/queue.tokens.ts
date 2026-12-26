/** Injection token of `QueueOutbox`. */
export const QUEUE_OUTBOX: unique symbol = Symbol.for("@starci/jobs/queue-outbox")

/** Injection token of `QueueWorkerRegistry`. */
export const QUEUE_WORKER_REGISTRY: unique symbol = Symbol.for("@starci/jobs/queue-worker-registry")

/** Injection token of `QueueRedelivery`. */
export const QUEUE_REDELIVERY: unique symbol = Symbol.for("@starci/jobs/queue-redelivery")

/** Injection token of `QueueTransport`, which a health probe asks too. */
export const QUEUE_TRANSPORT: unique symbol = Symbol.for("@starci/jobs/queue-transport")

/** Injection token of `QueueFactory`, which builds the BullMQ objects. */
export const QUEUE_FACTORY: unique symbol = Symbol.for("@starci/jobs/queue-factory")
