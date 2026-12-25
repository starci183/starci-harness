/**
 * How many starts a job gets. The runner of platform/jobs counts them on the job's row and parks the job after the last one. BullMQ is given the same number
 * for the deliveries that throw: each of those was a start, so it never ends a job before the row does.
 */
export const ATTEMPTS = 5

/**
 * How often BullMQ hands out again a job whose worker stopped in the middle: always (contexts/code/be/jobs/start-count.yaml). It counts the stops over the
 * whole life of the job, and past its limit it ends the job in Redis alone: the row would stay `running` and nobody would be told.
 */
export const MAX_STALLED: number = Number.MAX_SAFE_INTEGER

/** The pause after the first failed delivery; BullMQ doubles it with every further failure. */
export const BACKOFF_MS = 1000

/** How long a sent row stays open before the relay asks the broker for its job again: longer than most jobs run, short enough for whoever waits on a lost one. */
export const FOLLOW_AFTER_MS = 120_000

/** How often the relay asks for open rows again. */
export const FOLLOW_EVERY_MS = 10_000

/** The outbox row a delivery belongs to, and the resume it belongs to (0 = the first hand-over). */
export interface OutboxDelivery {
    /** The id of the row. */
    readonly id: string
    /** The resume the delivery was handed back by. */
    readonly resumeCount: number
}

const OUTBOX_DELIVERY = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\.r(\d+))?$/u

/** Reads the row a delivery id names; null for the tick of a scheduler, which has no row. */
export const outboxDeliveryOf = (deliveryId: string): OutboxDelivery | null => {
    const [, id, resume] = OUTBOX_DELIVERY.exec(deliveryId) ?? []
    return id === undefined ? null : { id, resumeCount: Number(resume ?? 0) }
}

/** The id a row is handed over under: its own, with the number of the resume that opened it again. */
export const outboxDeliveryId = (delivery: OutboxDelivery): string =>
    delivery.resumeCount === 0 ? delivery.id : `${delivery.id}.r${String(delivery.resumeCount)}`

/**
 * The delivery id of a scheduler's tick, from the id BullMQ gave it (`repeat:<scheduler>:<instant>`). BullMQ refuses a custom id that holds a colon, and a parked tick job goes back to the
 * queue under an id made of this one, so the colons are written as `encodeURIComponent` writes them: two ticks never fall together.
 */
export const tickDeliveryId = (brokerId: string): string => encodeURIComponent(brokerId)

/** The name the jobs of every queue carry inside their queue. */
export const jobNameOf = (queue: string): string => queue
