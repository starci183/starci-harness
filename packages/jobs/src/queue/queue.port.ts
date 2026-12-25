import type { EntityManager } from "typeorm"
import type { QueueHandler, QueueSchedulerDefinition } from "./queue.contracts.ts"

/** What a producer says beside the queue and the payload. */
export interface QueueWriteOptions {
    /** The id of the request that caused the job. */
    readonly correlationId: string
    /** The job inside the queue; absent: the name of the queue. */
    readonly job?: string | undefined
    /** The once key, which holds a `:`: a second write under the same key adds nothing while the first row exists. */
    readonly dedupeKey?: string | undefined
    /** The job is not handed to the broker before this instant; absent: at once. */
    readonly notBefore?: Date | undefined
    /** Strict order: of the jobs of a queue with the same key one is out at a time, in the order they were written. */
    readonly serialKey?: string | undefined
    /** The workspace the job belongs to, for the turns between workspaces and the most jobs one of them runs at once; absent: nobody's. */
    readonly workspaceId?: string | null | undefined
}

/** Where a producer writes a job. */
export interface QueueOutbox {
    /** Writes the job in the caller's transaction, so it exists exactly when the change that needs it commits. False when its once key was there already. */
    write(tx: EntityManager, queue: string, payload: object, options: QueueWriteOptions): Promise<boolean>
}

/** A delivery handed back to its queue under a new id. */
export interface RedeliveredJob {
    /** The queue. */
    readonly queue: string
    /** The job inside the queue. */
    readonly job: string
    /** The new delivery id. */
    readonly deliveryId: string
    /** The payload. */
    readonly payload: object
    /** The id of the request that caused the job. */
    readonly correlationId: string
    /** The workspace, or null. */
    readonly workspaceId: string | null
}

/** Hands back a job that has no outbox row, the tick of a scheduler; one that has a row is handed back by opening the row. */
export interface QueueRedelivery {
    /** Resolves once Redis has written the delivery down; an id the broker still has to do changes nothing. */
    redeliver(job: RedeliveredJob): Promise<void>
}

/** Where a handler and a schedule are registered, before the app has started. */
export interface QueueWorkerRegistry {
    /** Registers the handler of the queue it names; a second one for the same queue replaces the first. */
    add(handler: QueueHandler): void
    /** Registers a schedule. */
    addScheduler(scheduler: QueueSchedulerDefinition): void
    /** The queues with a handler that this process works. */
    worked(): readonly string[]
}
