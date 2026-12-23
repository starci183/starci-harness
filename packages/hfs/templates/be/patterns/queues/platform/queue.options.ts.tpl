import type { InjectionToken } from "@nestjs/common"
import type { Secret } from "@modules/platform/config"
import type { QueueSchedulerDefinition } from "./queue.contracts"

/** Where the queue outbox is: what both registrations, the running app and a one-off producer, know of it. */
export interface QueueLocation {
    /** The schema that holds the queue outbox and its functions in the database of each connection. */
    readonly schema: string
}

/** What the queues of one app need: where the declared Redis is, how the relay and the workers run, which connections hold an outbox, and the schedulers it registers. */
export interface QueueOptions extends QueueLocation {
    /** The runtime registration owns the relay, workers and schedulers. */
    readonly outboxOnly?: false
    /** The Redis host BullMQ talks to. */
    readonly redisHost: string
    /** The Redis port. */
    readonly redisPort: number
    /** The Redis database that holds this app's queue state. */
    readonly redisDb: number
    /** The Redis password from its sealed secret file; absent for a local Redis without auth. */
    readonly redisPassword?: Secret
    /** What every BullMQ key starts with: the shared default in a deployment, the run prefix of a test world. */
    readonly prefix: string
    /** The pause between two relay passes over an empty outbox. */
    readonly relayIntervalMs: number
    /** The most outbox rows one relay pass hands to BullMQ. */
    readonly relayBatch: number
    /** How many jobs one worker of the app runs at once. */
    readonly concurrency: number
    /** The tokens of the shared entity managers of the connections that hold a queue outbox of the app: the relay reads each of them. */
    readonly connections: ReadonlyArray<InjectionToken>
    /** The job schedulers the app registers at boot; BullMQ upserts them by id, so a pool of replicas fires each one once per interval. */
    readonly schedulers: ReadonlyArray<QueueSchedulerDefinition>
}

/** A one-off producer writes an outbox row and exits; the running app owns delivery. */
export interface QueueOutboxOnlyOptions extends QueueLocation {
    /** Registers only the transactional outbox writer, leaving delivery to the running app. */
    readonly outboxOnly: true
}

/** Registers either the running queue capability or only its transactional writer. */
export type QueueRegistrationOptions = QueueOptions | QueueOutboxOnlyOptions
