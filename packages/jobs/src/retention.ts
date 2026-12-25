/** How long finished jobs of one queue are kept: seconds in Redis, days in Postgres. */
export interface JobRetention {
    /** The seconds Redis keeps a completed delivery. */
    readonly completedSeconds: number
    /** The seconds Redis keeps a failed delivery. */
    readonly failedSeconds: number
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
