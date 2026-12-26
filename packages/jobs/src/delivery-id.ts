/** The outbox row a delivery belongs to, and the resume that handed it back (0 = the first hand-over). */
export interface OutboxDelivery {
    /** The id of the row. */
    readonly id: string
    /** The number of the resume. */
    readonly resumeCount: number
}

const OUTBOX_DELIVERY = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\.r(\d+))?$/u

/** The suffix a resume adds. It holds no colon, for BullMQ refuses a custom id with one. It is read from the end, once: a job key may hold a `.` itself, but must not end in `.r<digits>`. */
const RESUMED = /\.r\d+$/u

/** Reads the row a delivery id names; null for the tick of a scheduler, which has no row. */
export const outboxDeliveryOf = (deliveryId: string): OutboxDelivery | null => {
    const [, id, resume] = OUTBOX_DELIVERY.exec(deliveryId) ?? []
    return id === undefined ? null : { id, resumeCount: Number(resume ?? 0) }
}

/** The delivery id of the `resumeCount`th resume of a job. */
export const resumedDeliveryId = (jobKey: string, resumeCount: number): string => `${jobKey}.r${String(resumeCount)}`

/** The id a row is handed over under: its own, or that of the resume which opened it again. */
export const outboxDeliveryId = (delivery: OutboxDelivery): string => (delivery.resumeCount === 0 ? delivery.id : resumedDeliveryId(delivery.id, delivery.resumeCount))

/** The job key a delivery claims: its id without the suffix a resume added. */
export const jobKeyOf = (deliveryId: string): string => deliveryId.replace(RESUMED, "")

/** The resume that handed a delivery over, read from its id; 0 when none did. */
export const resumeCountOf = (deliveryId: string): number => Number(RESUMED.exec(deliveryId)?.[0].slice(2) ?? 0)

/**
 * The delivery id of a scheduler's tick, from the id BullMQ gave it (`repeat:<scheduler>:<instant>`). BullMQ refuses a custom id that holds a colon, and a parked tick job goes back
 * to the queue under an id made of this one, so the colons are written as `encodeURIComponent` writes them: two ticks never fall together.
 */
export const tickDeliveryId = (brokerId: string): string => encodeURIComponent(brokerId)

const TICK = /^repeat:(.+):(\d+)$/u

/** The schedule a tick belongs to and when it was due, in epoch milliseconds. */
export interface DeliveryTick {
    /** The id of the schedule. */
    readonly schedulerId: string
    /** When it was due. */
    readonly dueAt: number
}

/** Reads the tick a delivery id names; null for a job of the outbox, and for a tick somebody handed back. */
export const tickOf = (deliveryId: string): DeliveryTick | null => {
    if (!deliveryId.startsWith("repeat%3A")) return null
    const [, schedulerId, dueAt] = TICK.exec(decodeURIComponent(deliveryId)) ?? []
    return schedulerId === undefined ? null : { schedulerId, dueAt: Number(dueAt) }
}
