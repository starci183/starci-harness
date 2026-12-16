import { isPlainRecord } from "@starci/common"
import { DEADLINE_LABEL } from "./spec.ts"
import type { EngineService, EngineTask, EngineTaskState } from "./engine/types.ts"

/** A job as `run` created it: its service name and ID. */
export interface SwarmJobRef {
    readonly name: string
    readonly id: string
}

/** Where a job is. */
export type SwarmJobPhase = "pending" | "running" | "succeeded" | "failed"

/** Why a job failed. */
export type SwarmJobFailureReason = "TaskFailed" | "TaskRejected" | "TaskShutdown" | "TaskOrphaned" | "DeadlineExceeded"

/** Why a job failed, from its task's final state. */
export interface SwarmJobFailure {
    readonly reason: SwarmJobFailureReason
    /** The task's `Status.Err`, else its `Status.Message`, at most 500 characters: the Engine's words. */
    readonly message: string
    /** The container's exit code, when the Engine reports it. */
    readonly exitCode: number | null
}

/** A job's state, read from its service and its task states. */
export interface SwarmJobStatus extends SwarmJobRef {
    readonly phase: SwarmJobPhase
    /** When the service was created. */
    readonly createdAt: Date | null
    /** When Swarm created the task that ran (a task carries no container start time); null before a task exists. */
    readonly startedAt: Date | null
    /** When the task reached its final state; null while pending or running. */
    readonly finishedAt: Date | null
    /** When the package-enforced deadline passes; null without one. */
    readonly deadlineAt: Date | null
    /** Why it failed; null unless `phase` is `failed`. */
    readonly failure: SwarmJobFailure | null
    /** Tasks scheduled or running now. */
    readonly active: number
    /** Tasks in `complete`. */
    readonly succeeded: number
    /** Tasks in `failed`, `rejected`, `shutdown`, `remove` or `orphaned`. */
    readonly failed: number
    /** The service's labels. */
    readonly labels: Readonly<Record<string, string>>
}

const MAX_FAILURE_MESSAGE = 500

const ACTIVE: ReadonlySet<EngineTaskState> = new Set<EngineTaskState>(["new", "allocated", "pending", "assigned", "accepted", "preparing", "ready", "starting", "running"])
const COMPLETE: ReadonlySet<EngineTaskState> = new Set<EngineTaskState>(["complete"])
const ENDED: ReadonlySet<EngineTaskState> = new Set<EngineTaskState>(["failed", "rejected", "shutdown", "remove", "orphaned"])

const FAILURE_REASONS: Readonly<Partial<Record<EngineTaskState, SwarmJobFailureReason>>> = {
    failed: "TaskFailed",
    rejected: "TaskRejected",
    shutdown: "TaskShutdown",
    remove: "TaskShutdown",
    orphaned: "TaskOrphaned",
}

/** The string labels of a service spec. */
export const labelsOf = (service: EngineService): Readonly<Record<string, string>> => {
    const labels = service.Spec.Labels
    return isPlainRecord(labels) ? Object.fromEntries(Object.entries(labels).filter((entry): entry is [string, string] => typeof entry[1] === "string")) : {}
}

/** The service name of a spec, or its ID when the spec carries none. */
export const serviceNameOf = (service: EngineService): string => (typeof service.Spec.Name === "string" ? service.Spec.Name : service.ID)

/** The instant a deadline label holds, or null. */
export const deadlineOf = (labels: Readonly<Record<string, string>>): Date | null => {
    const value = labels[DEADLINE_LABEL]
    const at = value === undefined ? Number.NaN : Number(value)
    return Number.isSafeInteger(at) ? new Date(at) : null
}

const dateOf = (at: string | undefined): Date | null => {
    const parsed = at === undefined ? Number.NaN : Date.parse(at)
    return Number.isNaN(parsed) ? null : new Date(parsed)
}

const latestFirst = (left: EngineTask, right: EngineTask): number => (right.Status.Timestamp ?? right.CreatedAt ?? "").localeCompare(left.Status.Timestamp ?? left.CreatedAt ?? "")

/**
 * The state of a one-completion job from its task states (`TaskState` of API v1.44): a `complete` task is success; a
 * task in `new` through `starting` is pending and one in `running` is running; when no task is active, the latest task
 * in `failed`, `rejected`, `shutdown`, `remove` or `orphaned` is the failure. With restart condition none Swarm does not
 * replace a failed task, so the job is finished.
 */
export const jobStatusOf = (service: EngineService, tasks: readonly EngineTask[]): SwarmJobStatus => {
    const labels = labelsOf(service)
    const ordered = [...tasks].sort(latestFirst)
    const count = (states: ReadonlySet<EngineTaskState>): number => ordered.filter((task) => states.has(task.Status.State)).length
    const base = {
        name: serviceNameOf(service),
        id: service.ID,
        createdAt: dateOf(service.CreatedAt),
        deadlineAt: deadlineOf(labels),
        active: count(ACTIVE),
        succeeded: count(COMPLETE),
        failed: count(ENDED),
        labels,
    }
    const complete = ordered.find((task) => COMPLETE.has(task.Status.State))
    if (complete !== undefined) return { ...base, phase: "succeeded", startedAt: dateOf(complete.CreatedAt), finishedAt: dateOf(complete.Status.Timestamp), failure: null }
    const active = ordered.find((task) => ACTIVE.has(task.Status.State))
    if (active !== undefined) return { ...base, phase: active.Status.State === "running" ? "running" : "pending", startedAt: dateOf(active.CreatedAt), finishedAt: null, failure: null }
    const ended = ordered[0]
    if (ended === undefined) return { ...base, phase: "pending", startedAt: null, finishedAt: null, failure: null }
    return {
        ...base,
        phase: "failed",
        startedAt: dateOf(ended.CreatedAt),
        finishedAt: dateOf(ended.Status.Timestamp),
        failure: {
            reason: FAILURE_REASONS[ended.Status.State] ?? "TaskFailed",
            message: (ended.Status.Err ?? ended.Status.Message ?? "").slice(0, MAX_FAILURE_MESSAGE),
            exitCode: ended.Status.ContainerStatus?.ExitCode ?? null,
        },
    }
}

/** True for `succeeded` and `failed`. */
export const isFinished = (status: SwarmJobStatus): boolean => status.phase === "succeeded" || status.phase === "failed"
