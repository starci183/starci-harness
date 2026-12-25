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

/** How a process relays and works jobs. */
export interface QueueRuntimeOptions extends QueueStoreOptions {
    /** The Redis host. */
    readonly redisHost: string
    /** The Redis port. */
    readonly redisPort: number
    /** The Redis database that holds the queues of the app. */
    readonly redisDb: number
    /** The Redis password; absent for a local Redis without one. */
    readonly redisPassword?: RevealedSecret
    /** What every key of BullMQ starts with. */
    readonly prefix: string
    /** The pause between two looks at an empty outbox, in milliseconds. */
    readonly relayIntervalMs: number
    /** The most rows one look hands over. */
    readonly relayBatch: number
    /** How many jobs of a queue this process runs at once. */
    readonly concurrency: number
    /** The same for a queue that differs. */
    readonly concurrencyByQueue?: Readonly<Record<string, number>>
    /** The queues this process works and no other; absent: every one it has a handler for. */
    readonly onlyQueues?: readonly string[]
    /** The queues this process leaves to another; absent: none. */
    readonly skipQueues?: readonly string[]
    /** The schedules of the app; a processor may register more. */
    readonly schedulers: readonly QueueSchedulerDefinition[]
    /** How long finished jobs are kept; absent: `DEFAULT_RETENTION`. */
    readonly retention?: JobRetentionPolicy
}
