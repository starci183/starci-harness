/**
 * How long finished jobs of one queue are kept: seconds and a count in Redis, days in Postgres. Redis drops what is older or beyond the count, whichever comes first. The time alone holds nothing: a busy
 * hour may fill Redis, and a full Redis takes no job at all.
 */
export interface JobRetention {
    /** The seconds Redis keeps a completed delivery. */
    readonly completedSeconds: number
    /** The seconds Redis keeps a failed delivery. */
    readonly failedSeconds: number
    /** The most completed deliveries Redis keeps, 1 or more; absent: `COMPLETED_COUNT`. With none the relay would take each finished job for lost and hand it over again. */
    readonly completedCount?: number
    /** The most failed deliveries Redis keeps, 1 or more; absent: `FAILED_COUNT`. */
    readonly failedCount?: number
    /** The days Postgres keeps a completed job with its outbox row and settled effects. */
    readonly doneDays: number
}

/** The retention of an app: one window for every queue, and those of the queues that differ. */
export interface JobRetentionPolicy {
    /** The window of a queue `kinds` does not name. */
    readonly default: JobRetention
    /** The windows by queue name. */
    readonly kinds: Readonly<Record<string, JobRetention>>
}

/**
 * How many completed deliveries of a queue Redis keeps unless the queue says otherwise: about 2.6 MB with a payload of two ids and 11 MB with one of 8 KB, for each queue. The history of a job stands in
 * Postgres. This copy is read only within seconds, when the relay, or whoever hands a tick back, asks whether Redis still has what it was just given: a job that ran and was dropped by then looks lost and is
 * handed over again. It does not run twice, for its claim answers that it is over. In a burst of 4000 very short jobs a count of 200 handed 300 to 2800 of them over again, and 1000 at most 4.
 */
export const COMPLETED_COUNT = 1000

/** The same for the failed ones: they carry their stack traces, and the row in the database says what came of the job. */
export const FAILED_COUNT = 200

const MAINTENANCE: JobRetention = { completedSeconds: 600, failedSeconds: 86_400, doneDays: 1 }

/** The retention of an app that names none. */
export const DEFAULT_RETENTION: JobRetentionPolicy = {
    default: { completedSeconds: 3600, failedSeconds: 86_400, doneDays: 7 },
    kinds: { "platform.jobs.sweep": MAINTENANCE },
}

/** The window of a queue. */
export const retentionOf = (policy: JobRetentionPolicy, queue: string): JobRetention =>
    (Object.hasOwn(policy.kinds, queue) ? policy.kinds[queue] : undefined) ?? policy.default

/** The policy as `job_prune_by_kind` reads it. */
export const databaseRetention = (policy: JobRetentionPolicy): string =>
    JSON.stringify({
        defaultDays: policy.default.doneDays,
        days: Object.fromEntries(Object.entries(policy.kinds).map(([queue, window]) => [queue, window.doneDays])),
    })
