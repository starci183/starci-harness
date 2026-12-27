import { AsyncLocalStorage } from "node:async_hooks"
import { randomInt } from "node:crypto"
import type { FailureClass } from "@starci/nest-kit"
import type { EntityManager } from "typeorm"
import { callFunction } from "../database.ts"
import type { JobsQueryRunner } from "../database.ts"
import { resumedDeliveryId } from "../delivery-id.ts"
import { isEffectKey } from "../effects/effect-key.ts"
import type { EffectKey } from "../effects/effect-key.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import type { JobsHost } from "../host.ts"
import { NO_FRAMES } from "../live/live.frames.ts"
import type { JobFrames, LiveRow } from "../live/live.frames.ts"
import type { JobsStore } from "../schema-version.ts"
import { inFence, managerInFence } from "./fence.scope.ts"
import { isRunKey } from "./jobs.contracts.ts"
import type { AdvanceWrite, ClaimAnswer, ClaimedJob, ClaimParams, FailWrite, GuardedWrite, ParkedJob, ParkResult, ParkWrite, PutBackWrite, ResumedJob, ResumeFilter, RunKey } from "./jobs.contracts.ts"
import { JOBS_LOG_EVENTS } from "./jobs.log-events.ts"
import type { FencedWork, JobClaims, ScopedWork } from "./jobs.port.ts"

/** The most times the sweep hands one job back by itself; a person and a new build are not bound by it. */
export const RESUME_SWEEP_MAX = 3

/** From this claim of a job on, counted since it was last handed back, a stop gives no start back: a job that itself makes its process stop is set aside in the end. */
export const LET_GO_TOKENS_MAX = 20

/** The rest before the sweep first hands a job back, in seconds; it doubles with every resume. */
export const RESUME_PAUSE_SECONDS = 300

/** How long a claim waits for a free place of its workspace, in milliseconds, and the spread that keeps the waiting jobs from coming back at once. */
const SLOT_WAIT_MS = 2000
const SLOT_SPREAD_MS = 3000

/** The shortest and longest wait for a job another worker holds. */
const HELD_MIN_MS = 1000
const HELD_MAX_MS = 30_000

/** How long the jobs of a stopped workspace wait before they ask again. */
const INERT_WAIT_MS = 60_000

/** What `job_take` answers; a bigint arrives as text. */
type ClaimRow =
    | { readonly outcome: "done" | "outdated" | "unknown" | "busy" | "inert" }
    | { readonly outcome: "held"; readonly lease_expires_at: Date | null }
    | (LiveRow & {
          readonly outcome: "claimed" | "unalerted"
          readonly id: string
          readonly fencing_token: string
          readonly current_step: string | null
          readonly payload: object
          readonly starts: number
          readonly resume_count: number
          readonly workspace_id: string | null
          readonly failure_class: FailureClass | null
          readonly error: string | null
          readonly parked_build: string | null
          readonly given_up: boolean | null
          readonly told: boolean | null
      })

/** What `job_resume` answers. */
interface ResumedRow extends LiveRow {
    readonly id: string
    readonly kind: string
    readonly job: string
    readonly job_key: string
    readonly payload: object
    readonly resume_count: number
    readonly workspace_id: string | null
    readonly correlation_id: string | null
    readonly by_relay: boolean
}

/** What `job_awaiting_fix` answers. */
interface ParkedRow {
    readonly id: string
    readonly kind: string
    readonly job: string
    readonly workspace_id: string | null
    readonly failure_class: FailureClass
    readonly error: string
    readonly parked_at: Date
    readonly parked_since: Date
    readonly parked_build: string
    readonly resume_count: number
}

const resumedOf = (row: ResumedRow): ResumedJob => ({
    jobId: row.id,
    kind: row.kind,
    job: row.job,
    workspaceId: row.workspace_id,
    deliveryId: resumedDeliveryId(row.job_key, row.resume_count),
    payload: row.payload,
    correlationId: row.correlation_id ?? `resume:${row.id}`,
    byRelay: row.by_relay,
})

const buildOf = (filter: ResumeFilter): string | null => {
    if ("parkedBefore" in filter) return filter.parkedBefore
    return "sweep" in filter ? filter.sweep : null
}

const parkedOf = (row: ParkedRow): ParkedJob => ({
    jobId: row.id,
    kind: row.kind,
    job: row.job,
    workspaceId: row.workspace_id,
    failureClass: row.failure_class,
    reason: row.error,
    parkedAt: row.parked_at,
    parkedSince: row.parked_since,
    parkedBuild: row.parked_build,
    resumeCount: row.resume_count,
})

const claimedOf = ({ kind, job, correlationId }: ClaimParams, row: Extract<ClaimRow, { readonly outcome: "claimed" | "unalerted" }>): ClaimedJob => ({
    jobId: row.id,
    kind,
    job,
    workspaceId: row.workspace_id,
    correlationId,
    attempt: row.starts,
    resumeCount: row.resume_count,
    fencingToken: Number(row.fencing_token),
    currentStep: row.current_step,
    payload: row.payload,
})

/** The wait for a job another worker holds: until its claim runs out, and a second more. */
const heldWait = (leaseExpiresAt: Date | null, now: Date): number => {
    const left = leaseExpiresAt === null ? 0 : leaseExpiresAt.getTime() - now.getTime()
    return Math.min(HELD_MAX_MS, Math.max(HELD_MIN_MS, left + HELD_MIN_MS))
}

/** Who claims, and for how long. */
export interface JobClaimsOptions {
    /** The name of this worker, kept on the row for whoever looks; the fence never reads it. */
    readonly id: string
    /** How long a claim lasts unless it is renewed, in milliseconds. */
    readonly leaseMs: number
}

/**
 * The one owner of the job rows. A claim is one statement that raises the token in the store, so two workers never hold the same one; every other write names the token it was given, so a worker
 * that lost its claim changes nothing and learns it.
 */
export class JobClaimService implements JobClaims {
    readonly #store: JobsStore
    readonly #host: JobsHost
    readonly #options: JobClaimsOptions
    readonly #frames: JobFrames
    /** The token in force in this chain of calls. */
    readonly #scope = new AsyncLocalStorage<GuardedWrite>()

    constructor(store: JobsStore, host: JobsHost, options: JobClaimsOptions, frames: JobFrames = NO_FRAMES) {
        this.#store = store
        this.#host = host
        this.#options = options
        this.#frames = frames
    }

    async claim(params: ClaimParams): Promise<ClaimAnswer> {
        const { kind, job, jobKey, workspaceId, workspaceLimit, correlationId, payload, personOnly, sweepPauseMaxSeconds, topic, resumeCount } = params
        const now = this.#now()
        const [row] = await this.#call<ClaimRow>("job_take", [
            kind, job, jobKey, this.#options.id, this.#leaseEnd(now), JSON.stringify(payload), now, workspaceId, workspaceLimit, correlationId, personOnly,
            topic?.principalId ?? null, topic?.root ?? null, resumeCount ?? null, sweepPauseMaxSeconds ?? null,
        ])
        switch (row?.outcome) {
            case undefined:
            case "done":
            case "outdated":
                return { state: "over" }
            case "unknown":
                this.#host.logger.error(JOBS_LOG_EVENTS.DeliveryUnknown, undefined, { queue: kind, job, jobKey })
                return { state: "over" }
            case "busy":
                return { state: "waits", deferral: { afterMs: SLOT_WAIT_MS + randomInt(SLOT_SPREAD_MS), reason: "slot" } }
            case "inert":
                return { state: "waits", deferral: { afterMs: INERT_WAIT_MS, reason: "inert" } }
            case "held":
                return { state: "waits", deferral: { afterMs: heldWait(row.lease_expires_at, now), reason: "held" } }
            case "claimed":
                this.#frames.changed(this.#store.manager, [row])
                return { state: "claimed", job: claimedOf(params, row) }
            case "unalerted":
                return { state: "unalerted", job: claimedOf(params, row), park: { failureClass: row.failure_class ?? "code", reason: row.error ?? "", build: row.parked_build ?? "" }, standing: { givenUp: row.given_up ?? false, told: row.told ?? false } }
        }
    }

    async advance(write: AdvanceWrite): Promise<void> {
        await this.#guarded(managerInFence(write, this.#store.manager), "job_advance", write, [write.step, this.#now()])
    }

    async complete(write: GuardedWrite, tx: EntityManager = managerInFence(write, this.#store.manager)): Promise<void> {
        await this.#guarded(tx, "job_complete", write, [this.#now()])
    }

    async fail(write: FailWrite): Promise<void> {
        await this.#guarded(this.#store.manager, "job_fail", write, [write.reason, this.#now(), write.nextTryAt ?? null])
    }

    async putBack(write: PutBackWrite): Promise<Date> {
        const row = await this.#guarded<LiveRow & { readonly since: Date }>(this.#store.manager, "job_put_back", write, [write.reason, this.#now(), write.nextTryAt])
        return row.since
    }

    async letGo(write: GuardedWrite): Promise<void> {
        await this.#call("job_let_go", [write.jobId, write.expectedFencingToken, this.#now(), LET_GO_TOKENS_MAX])
    }

    async park(write: ParkWrite): Promise<ParkResult> {
        const row = await this.#guarded<LiveRow & { readonly alert_due: boolean; readonly given_up: boolean; readonly told: boolean }>(this.#store.manager, "job_park", write, [
            write.failureClass, write.reason, write.build, this.#now(), RESUME_SWEEP_MAX,
        ])
        return { alertDue: row.alert_due, givenUp: row.given_up, told: row.told }
    }

    async alerted(jobId: string, resumeCount: number): Promise<void> {
        await this.#call("job_alerted", [jobId, resumeCount, this.#now()])
    }

    async longAlertDue({ jobId, expectedFencingToken }: GuardedWrite): Promise<boolean> {
        return (await this.#call("job_long_alert_due", [jobId, expectedFencingToken])).length > 0
    }

    async longAlerted(jobId: string): Promise<void> {
        await this.#call("job_long_alerted", [jobId, this.#now()])
    }

    async heartbeat(write: GuardedWrite): Promise<boolean> {
        const rows = await this.#call("job_heartbeat", [write.jobId, write.expectedFencingToken, this.#leaseEnd(this.#now())])
        return rows.length === 1
    }

    withFence<T>(job: GuardedWrite, work: FencedWork<T>): Promise<T> {
        return inFence(job, this.#store.manager, (tx) => this.#guarded(tx, "job_fence", job, []), work)
    }

    finish<T>(job: GuardedWrite, work: FencedWork<T>): Promise<T> {
        return this.withFence(job, async (tx) => {
            const answer = await work(tx)
            await this.complete(job, tx)
            return answer
        })
    }

    fencedScope<T>(job: GuardedWrite, work: ScopedWork<T>): Promise<T> {
        return this.#scope.run(job, work)
    }

    async fenced<T>(work: FencedWork<T>): Promise<T> {
        return this.withFence(this.#inForce(), work)
    }

    async fencedOr<T>(manager: EntityManager, work: FencedWork<T>): Promise<T> {
        const job = this.#scope.getStore()
        return job === undefined ? manager.transaction(work) : this.withFence(job, work)
    }

    async finishScoped<T>(work: FencedWork<T>): Promise<T> {
        return this.finish(this.#inForce(), work)
    }

    async resume(filter: ResumeFilter): Promise<readonly ResumedJob[]> {
        const rows = await this.#call<ResumedRow>("job_resume", [
            "jobId" in filter ? filter.jobId : null,
            buildOf(filter),
            "sweep" in filter,
            this.#now(),
            RESUME_SWEEP_MAX,
            RESUME_PAUSE_SECONDS,
        ])
        this.#frames.changed(this.#store.manager, rows)
        return rows.map(resumedOf)
    }

    async unalertedTicks(): Promise<readonly ResumedJob[]> {
        return (await this.#call<ResumedRow>("job_unalerted_ticks", [this.#now()])).map(resumedOf)
    }

    async awaitingFix(): Promise<readonly ParkedJob[]> {
        return (await this.#call<ParkedRow>("job_awaiting_fix", [])).map(parkedOf)
    }

    runKey(job: ClaimedJob, step: string): RunKey {
        const key = `${job.jobId}:${step}:${String(job.fencingToken)}`
        if (!isRunKey(key)) throw new JobsError({ code: JOBS_ERROR_CODES.RunKeyInvalid, params: { jobId: job.jobId, step } })
        return key
    }

    effectKey(job: ClaimedJob, step: string, part?: string): EffectKey {
        const parts = part === undefined ? [step] : [step, part]
        const key = [job.jobId, ...parts].join(":")
        if (parts.some((text) => text.includes(":")) || !isEffectKey(key)) throw new JobsError({ code: JOBS_ERROR_CODES.RunKeyInvalid, params: { jobId: job.jobId, step } })
        return key
    }

    #now(): Date {
        return this.#host.clock.now()
    }

    #leaseEnd(now: Date): Date {
        return new Date(now.getTime() + this.#options.leaseMs)
    }

    #inForce(): GuardedWrite {
        const job = this.#scope.getStore()
        if (job === undefined) throw new JobsError({ code: JOBS_ERROR_CODES.ScopeMissing })
        return job
    }

    #call<Row extends object>(name: string, args: readonly unknown[], manager: JobsQueryRunner = this.#store.manager): Promise<readonly Row[]> {
        return callFunction<Row>(manager, this.#store.schema, name, args)
    }

    /** Calls a function that writes only while the token is the job's: no row back means that a newer worker owns the job. */
    async #guarded<Row extends LiveRow>(manager: JobsQueryRunner, name: string, write: GuardedWrite, args: readonly unknown[]): Promise<Row> {
        const [row] = await this.#call<Row>(name, [write.jobId, write.expectedFencingToken, ...args], manager)
        if (row === undefined) throw new JobsError({ code: JOBS_ERROR_CODES.FencedOut, params: { jobId: write.jobId, token: write.expectedFencingToken } })
        this.#frames.changed(manager, [row])
        return row
    }
}
