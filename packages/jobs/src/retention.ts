/**
 * How long finished jobs of one queue are kept: seconds and a count in Redis, days in Postgres. Redis drops what is older or beyond the count, whichever comes first. The time alone holds nothing: a busy
 * hour may fill Redis, and a full Redis takes no job at all.
 */
export interface JobRetention {
    /** The seconds Redis keeps a completed delivery. */
    readonly completedSeconds: number
    /** The seconds Redis keeps a failed delivery. */
    readonly failedSeconds: number
    /** The most completed deliveries Redis keeps; absent: `COMPLETED_COUNT`. */
    readonly completedCount?: number
    /** The most failed deliveries Redis keeps; absent: `FAILED_COUNT`. */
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
 * How many completed deliveries of a queue Redis keeps unless the queue says otherwise, about 1.3 MB with the usual payload of a few ids. Nothing reads them but the relay, which asks up to a few seconds
 * after it handed jobs over whether Redis still has them: one that ran and was dropped by then is handed over again, and its claim answers that it is over. The count is higher than what ends in that time.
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
