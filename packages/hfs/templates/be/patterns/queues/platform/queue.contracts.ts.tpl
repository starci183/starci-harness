/** The owned wire protocol marker of current BullMQ job envelopes. */
export const BULLMQ_JOB_SCHEMA = "starci/queue"

/** Common fields of a recurring task registered with BullMQ. */
interface QueueSchedulerBase {
    /** The queue the ticks go to; its processor handles every tick like any other job. */
    readonly queue: string
    /** The stable id of the scheduler. */
    readonly id: string
    /** The payload of every tick. */
    readonly payload?: object
}

/** A recurring task: BullMQ upserts it by `id`, so every replica of an app may register it and the deployment still fires it once per schedule. */
export type QueueSchedulerDefinition = QueueSchedulerBase & (
    | {
          /** The interval between two ticks, in milliseconds. */
          readonly everyMs: number
      }
    | {
          /** A cron expression evaluated in UTC by default. */
          readonly cron: string
          /** The time zone of the cron expression; defaults to `"UTC"`. */
          readonly tz?: "UTC"
      }
)

/** One job as a handler receives it. */
export interface QueueDelivery {
    /** The upstream correlation id, carried explicitly across the queue. */
    readonly correlationId: string
    /** The BullMQ job id: the outbox row id of an enqueued job, the tick id of a scheduled one. */
    readonly id: string
    /** The queue. */
    readonly queue: string
    /** The payload the producer wrote. */
    readonly payload: object
    /** How many deliveries were started, this one included; one that stopped with its worker counts like one that failed. */
    readonly attempt: number
}

/** A delivery handed back untouched: it comes again at the instant named, and costs the job no attempt. */
export interface QueueDeferral {
    /** When the delivery comes again. */
    readonly redeliverAt: Date
}

/** What handling a delivery answers: nothing when it is finished, or the deferral that puts it back. */
export type QueueHandling = QueueDeferral | undefined

/** The handler of one queue: it receives every delivery of the queue; a return completes the BullMQ job, a deferral puts it back and a throw lets BullMQ retry it. */
export interface QueueHandler {
    /** The queue this handler consumes. */
    readonly queue: string
    /** Handles one delivery. */
    handle(delivery: QueueDelivery): Promise<QueueHandling>
}
