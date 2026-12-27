import type { EntityManager } from "typeorm"
import type { EffectKey } from "../effects/effect-key.ts"
import type { JobFrame } from "../live/live.contracts.ts"
import type { FencedProcessor } from "./fenced.processor.ts"
import type { AdvanceWrite, ClaimAnswer, ClaimedJob, ClaimParams, ClosedJob, FailWrite, FlowAlert, GuardedWrite, JobRetryAnswer, JobRetryOutcome, JobStateRow, ParkedJob, ParkResult, ParkWrite, PutBackWrite, ResumedJob, ResumeFilter, RunKey } from "./jobs.contracts.ts"
import type { JobDefinition } from "./jobs.definition.ts"

/** The work of a fenced transaction. */
export type FencedWork<T> = (tx: EntityManager) => Promise<T>

/** The work done while a token is in force. */
export type ScopedWork<T> = () => Promise<T>

/** The one door to the job rows. A write under a token that is no longer the job's throws `JOBS_FENCED_OUT` and changes nothing. */
export interface JobClaims {
    /** Claims a job in one statement and raises its token. */
    claim(params: ClaimParams): Promise<ClaimAnswer>
    /** Records a finished step. */
    advance(write: AdvanceWrite): Promise<void>
    /** Ends the job, in `tx` when the caller's transaction also writes the next one. */
    complete(write: GuardedWrite, tx?: EntityManager): Promise<void>
    /** Ends this start; the job waits for the next. */
    fail(write: FailWrite): Promise<void>
    /** Puts back a job that found no place before it did anything: the claim ends and its start is given back in one statement. Answers since when the job is put back, over all its starts in a row. */
    putBack(write: PutBackWrite): Promise<Date>
    /** Gives the start of this claim back, when the process stops and lets go of the job; the claim itself runs out. It does nothing to a job that has ended, belongs to a newer token or was claimed twenty times. */
    letGo(write: GuardedWrite): Promise<void>
    /** Sets the job aside. */
    park(write: ParkWrite): Promise<ParkResult>
    /** Writes that the alert of the job, parked at this resume count, was raised; until then every delivery of it raises it again. */
    alerted(jobId: string, resumeCount: number): Promise<void>
    /** True while nobody was told that this job, still running under its token, runs very long. */
    longAlertDue(write: GuardedWrite): Promise<boolean>
    /** Writes that somebody was told of it; nobody is told of this job a second time. */
    longAlerted(jobId: string): Promise<void>
    /** Renews the claim of a running job; false when the token is no longer the job's. */
    heartbeat(write: GuardedWrite): Promise<boolean>
    /**
     * Runs `work` in one transaction that holds the job row under the token, so that no other worker can take the job before the commit.
     * Called inside an open block of the same job and token, however deep, it joins that transaction as a savepoint: it is committed with the outermost block, and an error nobody catches on the way
     * rolls everything back; one the outer work catches undoes this block alone. A block of another job or another token has a transaction of its own, and so has one that starts after the outer work is over.
     * Wait for each block before the next one starts: one beside another of the same transaction, or one the outer work leaves behind, is refused with `JOBS_FENCE_PARALLEL`.
     */
    withFence<T>(job: GuardedWrite, work: FencedWork<T>): Promise<T>
    /**
     * The same, and the job ends in that transaction: the next jobs `work` writes and the end of this one are one commit. Inside another block of the job the end counts once the outermost one is
     * committed, and is undone with it; let nothing of the job come after it, for a later block is refused as that of a job that is over.
     */
    finish<T>(job: GuardedWrite, work: FencedWork<T>): Promise<T>
    /** Runs `work` with the token of `job` in force: every `fenced` and `finishScoped` inside it, however deep, uses that token. */
    fencedScope<T>(job: GuardedWrite, work: ScopedWork<T>): Promise<T>
    /** `withFence` under the token in force, joining as that does; throws `JOBS_SCOPE_MISSING` when there is none. */
    fenced<T>(work: FencedWork<T>): Promise<T>
    /**
     * `fenced` when a token is in force, else a plain transaction of `manager`: for a write that is reached from a job and from elsewhere. With a token `manager` is not used: inside a plain transaction
     * of your own the block would still commit by itself and could wait for rows that one holds, so open the fenced block first and everything else inside it.
     */
    fencedOr<T>(manager: EntityManager, work: FencedWork<T>): Promise<T>
    /** `finish` under the token in force, joining as that does. */
    finishScoped<T>(work: FencedWork<T>): Promise<T>
    /** Opens the parked jobs the filter names. */
    resume(filter: ResumeFilter): Promise<readonly ResumedJob[]>
    /** The parked ticks whose alert was never raised, as they are handed to the broker once more; it changes nothing. */
    unalertedTicks(): Promise<readonly ResumedJob[]>
    /** The parked jobs, oldest first. */
    awaitingFix(): Promise<readonly ParkedJob[]>
    /** The key of one act of this claim. */
    runKey(job: ClaimedJob, step: string): RunKey
    /** The key of one act of this job, for `Effects.once`. */
    effectKey(job: ClaimedJob, step: string, part?: string): EffectKey
}

/** Where a producer reads how its jobs stand. */
export interface JobStates {
    /** The job of this id: that of its row, or of the outbox row it was written as. */
    byJobId(jobId: string): Promise<JobStateRow | null>
    /** The job written under this once key; null when there is none, or it was deleted after its time. */
    byDedupeKey(dedupeKey: string): Promise<JobStateRow | null>
    /** The jobs of a queue whose payload has `value` in `field`, oldest first; the finished ones only when `includeDone`. */
    byPayload(queue: string, field: string, value: string, includeDone?: boolean): Promise<readonly JobStateRow[]>
    /** The jobs of up to 20 chains of a principal, as a follower sees them: those that are not over first, then the newest, 500 at most. The caller has made sure who asks. */
    byRoots(principalId: string, roots: readonly string[]): Promise<readonly JobFrame[]>
}

/** What a person says with a press. */
export interface JobRetryOptions {
    /** The id of the person, kept on the row with the time. */
    readonly by: string
    /** What became of the acts of the job whose answer was lost; after `needs-outcome`. */
    readonly outcome?: JobRetryOutcome | undefined
}

/**
 * The one way a person starts a stopped job again, whoever else its declaration lets do it. It is a call in the transaction of the caller, so the row the person sees and the start are one commit, and
 * of two presses one starts the job. The job goes on where it stood, with the same payload and every start of its ladder; an act it has made is not made again, and one that was refused is.
 * It checks no right: the caller proves first that the job belongs to the person. Call it before the row of the app is written, for a worker locks the job first and then that row.
 */
export interface JobRetries {
    /** Starts the job of this payload, found by the once key its declaration makes of it. */
    retry<P extends object>(tx: EntityManager, definition: JobDefinition<P>, payload: P, options: JobRetryOptions): Promise<JobRetryAnswer>
    /** Starts the job of this id: that of an alert, a frame or a state, for a place that knows no more. */
    retryById(tx: EntityManager, jobId: string, options: JobRetryOptions): Promise<JobRetryAnswer>
}

/** Where a running job says how far it is. */
export interface JobProgress {
    /** Keeps `done` of `total` steps and the key of a label on the row; no text a person reads. */
    report(job: ClaimedJob, done: number, total: number, labelKey: string): Promise<void>
}

/** One step of a job. */
export interface JobStep {
    /** Does the step for the claimed job. */
    run(job: ClaimedJob): Promise<void>
}

/** Whom to tell when a job was set aside, was given up, or runs very long: the app gives it. */
export interface FlowAlerts {
    /**
     * Tells of a job. It is called until it has returned once, so a worker that dies in between makes it come twice, and the second call must do no harm: the same `kind`, `jobId` and
     * `resumeCount` are one alert, and of `flow-long` the same `jobId`.
     */
    raise(alert: FlowAlert): Promise<void>
}

/** How the staff of the app hear of the jobs a restore closed: the app gives it. */
export interface ClosedJobItems {
    /** Writes something staff see for each closed job, with `tx`: it is one commit with the closing, and a throw closes nothing. */
    write(jobs: readonly ClosedJob[], tx: EntityManager): Promise<void>
}

/** Where a module registers its processor, before the app has started. */
export interface JobProcessorRegistry {
    /** Registers the processor; a second one of the same job is refused. */
    add(processor: FencedProcessor): void
    /** True when this process runs the job. */
    handles(queue: string, job: string): boolean
}
