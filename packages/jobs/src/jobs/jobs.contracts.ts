import type { FailureClass } from "@starci/nest-kit"
import type { QueueDeferral } from "../queue/index.ts"

/** A job a worker claimed. */
export interface ClaimedJob {
    /** The id of the job row. */
    readonly jobId: string
    /** The queue. */
    readonly kind: string
    /** The job inside the queue. */
    readonly job: string
    /** The workspace the job belongs to, or null. */
    readonly workspaceId: string | null
    /** The id of the request that caused the job. */
    readonly correlationId: string
    /** The number of this start, from 1. A start is counted before its work runs, so a worker that died also spent one. */
    readonly attempt: number
    /** How many times the job was handed back after it was set aside. */
    readonly resumeCount: number
    /** The fencing token of this claim; every claim raises it, so an older worker holds a smaller one. */
    readonly fencingToken: number
    /** The last step a worker recorded, or null. */
    readonly currentStep: string | null
    /** The payload the producer wrote. */
    readonly payload: object
}

/** What a worker says when it claims a delivery. */
export interface ClaimParams {
    /** The queue. */
    readonly kind: string
    /** The job inside the queue. */
    readonly job: string
    /** The key of the job: its delivery id without the suffix of a resume. */
    readonly jobKey: string
    /** The workspace, or null. */
    readonly workspaceId: string | null
    /** The most jobs of this queue the workspace runs at once; null: no limit. */
    readonly workspaceLimit: number | null
    /** True when only a person hands the job back after it was set aside. */
    readonly personOnly: boolean
    /** The id of the request that caused the job. */
    readonly correlationId: string
    /** The payload, kept on the row by the first claim. */
    readonly payload: object
}

/** Why a job was set aside, and under which build. */
export interface JobPark {
    /** The class of the failure. */
    readonly failureClass: FailureClass
    /** Why it failed. */
    readonly reason: string
    /** The build it failed under; another build hands it back. */
    readonly build: string
}

/** What a claim answers: the job; that it is over; that it was set aside and nobody was told yet; or that it waits, and how long. */
export type ClaimAnswer =
    | { readonly state: "claimed"; readonly job: ClaimedJob }
    | { readonly state: "unalerted"; readonly job: ClaimedJob; readonly park: JobPark }
    | { readonly state: "over" }
    | { readonly state: "waits"; readonly deferral: QueueDeferral }

/** The target of a guarded write: the job and the token the writer holds. */
export interface GuardedWrite {
    /** The id of the job row. */
    readonly jobId: string
    /** The token of the writer's claim. */
    readonly expectedFencingToken: number
}

/** A guarded write that records a finished step. */
export interface AdvanceWrite extends GuardedWrite {
    /** The step. */
    readonly step: string
}

/** A guarded write that ends a start as failed. */
export interface FailWrite extends GuardedWrite {
    /** Why it failed. */
    readonly reason: string
}

/** A guarded write that sets the job aside. */
export interface ParkWrite extends GuardedWrite, JobPark {}

/** What a park answers. */
export interface ParkResult {
    /** True when no alert was raised yet since the job was last handed back. */
    readonly alertDue: boolean
}

/** Which parked jobs to hand back: one, at a person's word; those another build than `parkedBefore` set aside; or those the sweep of the build `sweep` may take. */
export type ResumeFilter = { readonly jobId: string } | { readonly parkedBefore: string } | { readonly sweep: string }

/** A parked job that is open again. */
export interface ResumedJob {
    /** The id of the job row. */
    readonly jobId: string
    /** The queue. */
    readonly kind: string
    /** The job inside the queue. */
    readonly job: string
    /** The workspace, or null. */
    readonly workspaceId: string | null
    /** The id of its next delivery, `<jobKey>.r<n>`. */
    readonly deliveryId: string
    /** The payload. */
    readonly payload: object
    /** The id of the request that caused the job. */
    readonly correlationId: string
    /** True when the relay hands it out by its outbox row; false for a tick, which has none. */
    readonly byRelay: boolean
}

/** A job set aside until somebody, or a new build, hands it back. */
export interface ParkedJob {
    /** The id of the job row. */
    readonly jobId: string
    /** The queue. */
    readonly kind: string
    /** The job inside the queue. */
    readonly job: string
    /** The workspace, or null. */
    readonly workspaceId: string | null
    /** The class of its failure. */
    readonly failureClass: FailureClass
    /** Why it failed. */
    readonly reason: string
    /** Since when. */
    readonly parkedAt: Date
    /** The build it failed under. */
    readonly parkedBuild: string
    /** How many times it was handed back before. */
    readonly resumeCount: number
}

/** The one alert of a job that was set aside. */
export interface ParkedFlowAlert {
    /** The kind of the alert. */
    readonly kind: "flow-parked"
    /** The id of the job row, which `ParkedJobResumeRequests.request` takes. */
    readonly jobId: string
    /** The queue. */
    readonly flowKind: string
    /** The job inside the queue. */
    readonly job: string
    /** The workspace, or null. */
    readonly workspaceId: string | null
    /** The class of the failure. */
    readonly failureClass: FailureClass
    /** Why it failed. */
    readonly reason: string
    /** The id of the request that caused the job. */
    readonly correlationId: string
    /** The payload, for the ids an app shows. */
    readonly payload: object
    /** The start it failed on. */
    readonly attempt: number
    /** How many times it was handed back before. */
    readonly resumeCount: number
    /** The build it failed under. */
    readonly build: string
    /** What a person may do. */
    readonly action: "resume"
}

/** The key of one act of one claim, `<jobId>:<step>:<fencingToken>`: another claim has another. Only `JobClaims.runKey` makes one. */
export type RunKey = string & {
    /** The brand that keeps a plain string from passing; it never exists at run time. */
    readonly __runKey: unique symbol
}

const RUN_KEY = /^[^:]+:[^:]+:\d+$/u

/** True when the text has the shape of a run key. */
export const isRunKey = (text: string): text is RunKey => RUN_KEY.test(text)

/** Where a job stands for its producer: not claimed yet, running, waiting for its next start, set aside, finished, or closed by a restore before it was over. */
export type JobState = "queued" | "running" | "retrying" | "parked" | "done" | "closed"

/** One job as its producer reads it. */
export interface JobStateRow {
    /** The id of the job row; that of the outbox row until the job is first claimed. */
    readonly jobId: string
    /** The queue. */
    readonly queue: string
    /** The job inside the queue. */
    readonly job: string
    /** Where it stands. */
    readonly state: JobState
    /** When the claim of a running job runs out, or null. */
    readonly leaseExpiresAt: Date | null
    /** How many times it was handed back. */
    readonly resumeCount: number
    /** The workspace, or null. */
    readonly workspaceId: string | null
    /** The payload. */
    readonly payload: object
    /** When it was written. */
    readonly createdAt: Date
    /** The once key it was written with. */
    readonly dedupeKey?: string
}

/** A job a restore closed: ids only, never a text. */
export interface ClosedJob {
    /** The id of the outbox row. */
    readonly id: string
    /** The queue. */
    readonly queue: string
    /** The job inside the queue. */
    readonly job: string
    /** The workspace, or null. */
    readonly workspaceId: string | null
    /** When it was written. */
    readonly createdAt: Date
    /** The ids of its payload and what the hook `job_belongs` of the app adds. */
    readonly belongs: object
}
