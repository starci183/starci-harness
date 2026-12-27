import type { FailureClass } from "@starci/nest-kit"
import type { QueueDeferral } from "../queue/index.ts"
import type { JobProgressTopic } from "./jobs.definition.ts"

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
    /** The longest pause between two sweeps of a job they hand back without limit, in seconds; absent: they do it a few times. */
    readonly sweepPauseMaxSeconds?: number | undefined
    /** The id of the request that caused the job. */
    readonly correlationId: string
    /** The payload, kept on the row by the first claim. */
    readonly payload: object
    /** Who may follow the job, for a row whose producer did not say it. */
    readonly topic?: JobProgressTopic | null
    /** Which resume handed the delivery over (0: none). One from before the last resume of the job is over. Absent: it is not asked. */
    readonly resumeCount?: number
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

/** Who still acts on a job that was set aside. */
export interface ParkStanding {
    /** True when the sweep does not take it up by itself: a person or a new build does. */
    readonly givenUp: boolean
    /** True when somebody was told since the last time a person or a new build handed it back. */
    readonly told: boolean
}

/** What a claim answers: the job; that it is over; that it was set aside and nobody was told yet; or that it waits, and how long. */
export type ClaimAnswer =
    | { readonly state: "claimed"; readonly job: ClaimedJob }
    | { readonly state: "unalerted"; readonly job: ClaimedJob; readonly park: JobPark; readonly standing: ParkStanding }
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
    /** When the next start is due; whoever reads how the job stands sees it. */
    readonly nextTryAt?: Date
}

/** A guarded write that puts back a job which found no place. */
export interface PutBackWrite extends GuardedWrite {
    /** What is full. */
    readonly reason: string
    /** When the job asks again. */
    readonly nextTryAt: Date
}

/** A guarded write that sets the job aside. */
export interface ParkWrite extends GuardedWrite, JobPark {}

/** What a park answers. */
export interface ParkResult extends ParkStanding {
    /** True when somebody is to be told: of the first park since the job was handed back, and once more when the sweep has given the job up since. */
    readonly alertDue: boolean
}

/** What a person says of an act whose answer was lost: it was made, or it was not. */
export type JobRetryOutcome = "made" | "notMade"

/**
 * What became of a press. `started`: by this one. `running`: a worker holds the job, or it waits for its turn, as after another press. `done`: it is over. `needs-outcome`: the answer of an act was lost, so
 * the person has to say what became of it. `no-lost-act`: the person said that an act was made, and none is lost any more; nothing was started. `unknown-job`: there is none.
 */
export type JobRetryAnswer = "started" | "running" | "done" | "needs-outcome" | "no-lost-act" | "unknown-job"

/** What a stopped job waits for that nobody but a person starts again: the person, or first the person's word on an act whose answer was lost. */
export type JobWaitsFor = "person" | "outcome"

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
    /** When it was set aside the last time; each try of the sweep that fails moves it. */
    readonly parkedAt: Date
    /** Since when it stands: the first time it was set aside since a person last handed it back. */
    readonly parkedSince: Date
    /** The build it failed under. */
    readonly parkedBuild: string
    /** How many times it was handed back before. */
    readonly resumeCount: number
}

/** What every alert says of its job. */
interface FlowAlertJob {
    /** The id of the job row, which `ParkedJobResumeRequests.request` takes. */
    readonly jobId: string
    /** The queue. */
    readonly flowKind: string
    /** The job inside the queue. */
    readonly job: string
    /** The workspace, or null. */
    readonly workspaceId: string | null
    /** The id of the request that caused the job. */
    readonly correlationId: string
    /** The payload, for the ids an app shows. */
    readonly payload: object
    /** The start it is on, or failed on. */
    readonly attempt: number
    /** How many times it was handed back before. */
    readonly resumeCount: number
    /** The build it runs or failed under. */
    readonly build: string
}

/** A job was set aside; the same `kind`, `jobId` and `resumeCount` are one alert. */
export interface ParkedFlowAlert extends FlowAlertJob {
    /** `flow-given-up`: somebody was told that it was set aside, the sweep has tried it again since, and does so no more. */
    readonly kind: "flow-parked" | "flow-given-up"
    /** The class of the failure. */
    readonly failureClass: FailureClass
    /** Why it failed. */
    readonly reason: string
    /** True when the sweep takes the job up again by itself; false when it waits for a person or a new build. */
    readonly triedAgain: boolean
    /** What the job waits for when nobody but a person starts it again; absent when the sweep or a new build may as well. */
    readonly waitsFor?: JobWaitsFor
    /** What a person may do. */
    readonly action: "resume"
}

/** A job has run for twenty of its leases and goes on: its work may never end, and until then it holds its place. The same `kind` and `jobId` are one alert, once in the life of the job. */
export interface LongFlowAlert extends FlowAlertJob {
    /** The kind of the alert. */
    readonly kind: "flow-long"
    /** How long this start has run, in seconds. */
    readonly seconds: number
    /** What a person may do: look whether the work still moves. */
    readonly action: "look"
}

/** What `FlowAlerts` is told. */
export type FlowAlert = ParkedFlowAlert | LongFlowAlert

/** The key of one act of one claim, `<jobId>:<step>:<fencingToken>`: another claim has another. Only `JobClaims.runKey` makes one. */
export type RunKey = string & {
    /** The brand that keeps a plain string from passing; it never exists at run time. */
    readonly __runKey: unique symbol
}

const RUN_KEY = /^[^:]+:[^:]+:\d+$/u

/** True when the text has the shape of a run key. */
export const isRunKey = (text: string): text is RunKey => RUN_KEY.test(text)

/** How far a job is, as its worker reported it last. */
export interface JobProgressState {
    /** The steps done. */
    readonly done: number
    /** The steps there are. */
    readonly total: number
    /** The key of the label an app shows; no text a person reads. */
    readonly labelKey: string
}

/** Where a job stands for its producer: not claimed yet or handed back and not started again, running, waiting for its next start, set aside, finished, or closed by a restore before it was over. */
export type JobState = "queued" | "running" | "retrying" | "parked" | "done" | "closed"

/** That a job waits because what it needs is full, and not because it failed: it spends no try, however long. */
export interface JobPutBack {
    /** Since when each of its starts was put back. */
    readonly since: Date
    /** What was full the last time. */
    readonly reason: string
}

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
    /** How far it is, as its worker reported it last; null when it never did. */
    readonly progress: JobProgressState | null
    /** The earliest time a `queued` or `retrying` job starts, or null; it may have passed. */
    readonly nextTryAt: Date | null
    /** Why a `retrying` job waits whose last start was put back; absent when it waits after a failure. */
    readonly putBack?: JobPutBack
    /** Since when it stands: the first time it was set aside, kept while the sweep or a new build tries it again. Absent once it is done or a person has handed it back. */
    readonly parkedSince?: Date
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
    /** The once key it was written with, or null. */
    readonly dedupeKey: string | null
    /** The ids of its payload and what the hook `job_belongs` of the app adds: whose it is, for a person who has to recognise it. */
    readonly belongs: object
}
