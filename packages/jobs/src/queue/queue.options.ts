import type { InjectionToken } from "@nestjs/common"
import type { JobRetentionPolicy } from "../retention.ts"
import type { QueueSchedulerDefinition } from "./queue.contracts.ts"

/** Where the outbox of an app lies. */
export interface QueueStoreOptions {
    /** The token of the entity manager of the connection that holds the outbox. */
    readonly connection: InjectionToken
    /** The schema of that connection that holds the tables and functions of the package. */
    readonly schema: string
}

/** A secret that shows its text only when asked. */
export interface RevealedSecret {
    /** The text. */
    reveal(): string
}

/** The Redis that holds the queues of an app. */
export interface JobsRedisOptions {
    /** The host. */
    readonly host: string
    /** The port. */
    readonly port: number
    /** The number of the database. */
    readonly db: number
    /** The password; absent for a local Redis without one. */
    readonly password?: RevealedSecret
    /** What every key of BullMQ starts with; the package adds the name of the database and the schema, so registrations that share a Redis keep apart. */
    readonly prefix: string
}

/** How a process looks at the outbox. */
export interface JobsRelayOptions {
    /** The pause between two looks at an empty outbox, in milliseconds. */
    readonly intervalMs: number
    /** The most rows one look hands over. */
    readonly batch: number
}

/** Which queues a process works, and how many jobs at once. */
export interface JobsQueuesOptions {
    /** How many jobs of a queue this process runs at once. */
    readonly concurrency: number
    /** The same for a queue that differs. */
    readonly concurrencyByQueue?: Readonly<Record<string, number>>
    /** The queues this process works and no other, beside the sweep of parked jobs, which every process works; absent: every one it has a handler for. */
    readonly only?: readonly string[]
    /** The queues this process leaves to another; absent: none. */
    readonly skip?: readonly string[]
    /** The schedules of the app; a processor may register more. */
    readonly schedulers?: readonly QueueSchedulerDefinition[]
}

/** How a process relays and works jobs. */
export interface QueueRuntimeOptions extends QueueStoreOptions {
    /** The Redis it works with. */
    readonly redis: JobsRedisOptions
    /** How it looks at the outbox. */
    readonly relay: JobsRelayOptions
    /** Which queues it works. */
    readonly queues: JobsQueuesOptions
    /** How long finished jobs are kept; absent: `DEFAULT_RETENTION`. */
    readonly retention?: JobRetentionPolicy
}
