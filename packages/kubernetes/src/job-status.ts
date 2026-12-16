import type { V1Job, V1JobCondition } from "@kubernetes/client-node"
import type { JobFailure, JobPhase, JobStatus } from "./job-spec.ts"

const isTrue = (conditions: readonly V1JobCondition[], ...types: readonly string[]): V1JobCondition | null =>
    conditions.find((condition) => types.includes(condition.type) && condition.status === "True") ?? null

const dateOf = (value: Date | string | undefined): Date | null => {
    if (value === undefined) return null
    const date = value instanceof Date ? value : new Date(value)
    return Number.isNaN(date.getTime()) ? null : date
}

/**
 * The phase of a Job from its conditions and counts: `Complete` (or `SuccessCriteriaMet`) is succeeded, `Failed` (or `FailureTarget`,
 * set while the last pods terminate) is failed; otherwise a ready pod (or, on a cluster that does not count ready pods, an active one)
 * is running, and anything else is pending.
 */
export const phaseOf = (job: V1Job): JobPhase => {
    const conditions = job.status?.conditions ?? []
    if (isTrue(conditions, "Failed", "FailureTarget") !== null) return "failed"
    if (isTrue(conditions, "Complete", "SuccessCriteriaMet") !== null) return "succeeded"
    const ready = job.status?.ready
    if (ready === undefined ? (job.status?.active ?? 0) > 0 : ready > 0) return "running"
    return "pending"
}

const failureOf = (job: V1Job): JobFailure | null => {
    const condition = isTrue(job.status?.conditions ?? [], "Failed", "FailureTarget")
    return condition === null ? null : { reason: condition.reason ?? "", message: condition.message ?? "" }
}

const finishedAtOf = (job: V1Job, phase: JobPhase): Date | null => {
    if (phase === "succeeded") return dateOf(job.status?.completionTime) ?? dateOf(isTrue(job.status?.conditions ?? [], "Complete", "SuccessCriteriaMet")?.lastTransitionTime)
    if (phase === "failed") return dateOf(isTrue(job.status?.conditions ?? [], "Failed", "FailureTarget")?.lastTransitionTime)
    return null
}

/** The status of a Job as this package reports it. */
export const jobStatusOf = (job: V1Job, namespace: string): JobStatus => {
    const phase = phaseOf(job)
    return {
        name: job.metadata?.name ?? "",
        uid: job.metadata?.uid ?? "",
        namespace: job.metadata?.namespace ?? namespace,
        phase,
        createdAt: dateOf(job.metadata?.creationTimestamp),
        startedAt: dateOf(job.status?.startTime),
        finishedAt: finishedAtOf(job, phase),
        failure: failureOf(job),
        active: job.status?.active ?? 0,
        succeeded: job.status?.succeeded ?? 0,
        failed: job.status?.failed ?? 0,
        labels: { ...(job.metadata?.labels ?? {}) },
    }
}

/** True once a Job has succeeded or failed. */
export const isFinished = (status: JobStatus): boolean => status.phase === "succeeded" || status.phase === "failed"
