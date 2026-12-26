/** The marker of the envelope a job travels in: whatever Redis holds without it is refused before a handler sees it. */
export const QUEUE_ENVELOPE = "starci/queue"

/** Work that runs on a schedule: BullMQ keeps one per `id`, so every replica registers it and it still fires once for the whole deployment. */
export type QueueSchedulerDefinition = {
    /** The queue the ticks go to. */
    readonly queue: string
    /** The job each tick runs; absent: the one job of the queue. */
    readonly job?: string
    /** The stable id of the scheduler. */
    readonly id: string
    /** The payload of every tick; `tickId` is added to it. */
    readonly payload?: object
} & (
    | {
          /** The interval between two ticks, in milliseconds. */
          readonly everyMs: number
      }
    | {
          /** The cron expression of the ticks. */
          readonly cron: string
          /** The IANA time zone the expression is read in; absent: UTC. */
          readonly timeZone?: string
      }
)

/** One job as a handler receives it. */
export interface QueueDelivery {
    /** The id of the outbox row, with `.r<n>` after a resume, or the id of a tick (`tickDeliveryId`). */
    readonly id: string
    /** The queue. */
    readonly queue: string
    /** The job inside the queue; the name of the queue when its producer named none. */
    readonly job: string
    /** The workspace the job belongs to; null for a job of nobody's. */
    readonly workspaceId: string | null
    /** The id of the request that caused the job. */
    readonly correlationId: string
    /** The payload the producer wrote; that of a tick also holds `tickId`, the same on every replica. */
    readonly payload: object
    /** When the job became due, in epoch milliseconds; null for a tick. */
    readonly dueAt: number | null
    /** True for the tick of a schedule the processes of the app register, and not for that of one the app keeps itself, such as one a row of its own has. */
    readonly registered?: boolean
}

/** A delivery handed back untouched: it comes again after the wait and costs the job no try. */
export interface QueueDeferral {
    /** How long it waits, in milliseconds of the broker's own time: a clock an app sets does not move it. */
    readonly afterMs: number
    /** Why, for the log. */
    readonly reason: string
}

/** What a handler answers: nothing when the job is over, done or parked, or the deferral that puts the delivery back. */
export type QueueHandling = QueueDeferral | undefined

/** The handler of one queue. An answer without a deferral ends the outbox row of the job; a throw lets the broker bring the delivery again. */
export interface QueueHandler {
    /** The queue it handles. */
    readonly queue: string
    /** Handles one delivery. */
    handle(delivery: QueueDelivery): Promise<QueueHandling>
    /** Lets go of what it still works on: the process stops, and the running jobs had their time to settle. The stop waits for it. */
    letGo?(): Promise<void>
}
