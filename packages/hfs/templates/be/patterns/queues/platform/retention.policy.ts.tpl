/** One retention window per queue kind. Redis ages are seconds and database ages are days. */
interface JobRetention {
    readonly completedSeconds: number
    readonly failedSeconds: number
    readonly doneDays: number
}

const standard: JobRetention = { completedSeconds: 3600, failedSeconds: 86_400, doneDays: 7 }
const maintenance: JobRetention = { completedSeconds: 600, failedSeconds: 86_400, doneDays: 1 }

const byKind: Readonly<Record<string, JobRetention>> = {
    "platform.jobs.sweep": maintenance,
    "platform.jobs.prune": maintenance,
}

/** A kind is the queue name shared by all its deliveries, including resumed jobs. */
export const retentionOf = (kind: string): JobRetention =>
    Object.hasOwn(byKind, kind) ? byKind[kind] ?? standard : standard

/** BullMQ applies each age to the corresponding finished set of this queue. */
export const brokerRetention = (kind: string): { removeOnComplete: { age: number }; removeOnFail: { age: number } } => {
    const policy = retentionOf(kind)
    return { removeOnComplete: { age: policy.completedSeconds }, removeOnFail: { age: policy.failedSeconds } }
}

/** One parameter for the bounded database prune. Unknown kinds use the same fallback as Redis. */
export const databaseRetention: string = JSON.stringify({
    defaultDays: standard.doneDays,
    days: Object.fromEntries(Object.entries(byKind).map(([kind, policy]) => [kind, policy.doneDays])),
})
