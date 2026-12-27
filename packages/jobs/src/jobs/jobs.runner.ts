import { randomInt } from "node:crypto"
import type { OnModuleDestroy, OnModuleInit } from "@nestjs/common"
import { DomainError } from "@starci/common"
import { classifyFailure } from "@starci/nest-kit"
import type { FailureClass } from "@starci/nest-kit"
import { jobKeyOf, resumeCountOf } from "../delivery-id.ts"
import { isFencedOut, JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import type { JobRun, JobsHost, JobStart, LongRunningJobs } from "../host.ts"
import type { QueueDelivery, QueueHandling, QueueWorkerRegistry } from "../queue/index.ts"
import { BegunActs, underClaim } from "./claim.scope.ts"
import type { FencedProcessor } from "./fenced.processor.ts"
import type { ClaimAnswer, ClaimedJob, GuardedWrite, JobPark, JobWaitsFor, ParkedFlowAlert, ParkStanding } from "./jobs.contracts.ts"
import { failureTextOf } from "./jobs.failure.ts"
import type { JobsConfig } from "./jobs.config.ts"
import { topicOf } from "../live/live.topic.ts"
import { JOB_LADDERS, pauseAfter } from "./jobs.ladders.ts"
import type { JobLadder } from "./jobs.ladders.ts"
import { JOBS_LOG_EVENTS } from "./jobs.log-events.ts"
import type { FlowAlerts, JobClaims, JobProcessorRegistry } from "./jobs.port.ts"
import { JobNotNow, NotNowRefusedError } from "./not-now.ts"

/** The most jobs of one queue a workspace runs at once. */
export interface WorkspaceConcurrency {
    /** The limit of a queue `byQueue` does not name. */
    readonly default: number
    /** The limits by queue. */
    readonly byQueue?: Readonly<Record<string, number>>
}

/** What the runner reads of the options. */
export interface JobRunnerOptions {
    /** The build kept on a job that was set aside, and the lease its claim is renewed within. */
    readonly worker: Pick<JobsConfig, "build" | "leaseMs">
    /** The most jobs of one queue a workspace runs at once; absent: 4. */
    readonly workspaceConcurrency?: WorkspaceConcurrency
}

const DEFAULT_WORKSPACE_CONCURRENCY = 4

/** How long a delivery waits when its claim or its end could not be written, in milliseconds, and the spread that keeps the waiting ones from coming back at once. */
const UNRECORDED_WAIT_MS = 5000
const UNRECORDED_SPREAD_MS = 10_000

/** How long a delivery waits whose job a newer worker owns, in milliseconds. */
const FENCED_WAIT_MS = 5000

/** How long a stop waits for the starts it gives back, in milliseconds. */
const LET_GO_MS = 2000

/** How long the delivery of a parked job waits whose alert could not be raised, in milliseconds, and its spread. */
const ALERT_WAIT_MS = 30_000
const ALERT_SPREAD_MS = 30_000

/** How long a job waits for a process that has its processor: in a rollout one of the build before may get it first, and nobody is told of a fault that is none. */
const UNKNOWN_JOB_MS = 900_000

/** The pause between two looks for such a process, in milliseconds. */
const UNKNOWN_JOB_WAIT_MS = 15_000

/** After how many renewals of its claim a running job is told of, and again after as many more: twenty leases, twenty minutes with the usual one. */
const LONG_AFTER_RENEWALS = 60

/** Why a delivery cannot run in this process. */
interface Refusal {
    readonly failureClass: FailureClass
    readonly reason: string
}

const keyOf = (queue: string, job: string): string => JSON.stringify([queue, job])

const startOf = ({ kind, job, correlationId }: ClaimedJob): JobStart => ({ queue: kind, job, correlationId })

/** What an alert says of the job, whatever happened to it. */
const alertOf = ({ jobId, kind, job, workspaceId, correlationId, payload, attempt, resumeCount }: ClaimedJob): Omit<ParkedFlowAlert, "kind" | "action" | "triedAgain" | "waitsFor" | keyof JobPark> => ({
    jobId, flowKind: kind, job, workspaceId, correlationId, payload, attempt, resumeCount,
})

const writeOf = (job: ClaimedJob): GuardedWrite => ({ jobId: job.jobId, expectedFencingToken: job.fencingToken })

/**
 * Runs the jobs, and is the one place that judges a failure. It claims each delivery, calls the processor while it renews the claim, and writes the end. A failure that passes waits for its
 * next start as the ladder says; any other one, one on the last start, a payload the guard refuses and a job nobody runs are set aside with an alert, and one more when the sweep has given the job up, so that no job ends in silence. What
 * could not be written has not ended: the delivery waits and comes again.
 */
export class JobRunnerService implements JobProcessorRegistry, OnModuleInit, OnModuleDestroy {
    readonly #options: JobRunnerOptions
    readonly #claims: JobClaims
    readonly #queues: QueueWorkerRegistry
    readonly #alerts: FlowAlerts
    readonly #host: JobsHost
    readonly #processors = new Map<string, FencedProcessor>()
    /** The jobs that have run for twenty of their leases, and since when. */
    readonly #long = new Map<string, { readonly job: ClaimedJob; readonly started: number }>()
    /** Lets go of the claim of each job whose work still runs. */
    readonly #held = new Set<() => Promise<void>>()
    /** The process has begun to stop. */
    #stopping = false
    /** The running jobs had their time, and this process lets go of all it still has. */
    #closed = false

    constructor(options: JobRunnerOptions, claims: JobClaims, queues: QueueWorkerRegistry, alerts: FlowAlerts, host: JobsHost) {
        this.#options = options
        this.#claims = claims
        this.#queues = queues
        this.#alerts = alerts
        this.#host = host
    }

    onModuleInit(): void {
        this.#guard(() => { this.#host.metrics.longRunning?.(() => this.#longRunning()) })
    }

    /** The first thing Nest calls in a stop, before any part of the app cuts off its own calls. */
    onModuleDestroy(): void {
        this.#stopping = true
    }

    /** The running jobs had their time to settle. One that still works is let go of: its claim runs out and another worker takes the job, and nothing of it holds this process open. A stop is no fault of the job, so its start is given back while the database is still there. */
    async #letGo(): Promise<void> {
        this.#closed = true
        const given = Promise.all([...this.#held].map((letGo) => letGo()))
        let cancel = (): void => undefined
        await Promise.race([given, new Promise<void>((resolve) => { cancel = this.#host.timer.schedule(resolve, LET_GO_MS) })])
        cancel()
    }

    async #giveBack(job: ClaimedJob): Promise<void> {
        try {
            await this.#claims.letGo(writeOf(job))
        } catch (error) {
            this.#host.logger.warn(JOBS_LOG_EVENTS.LetGoNotRecorded, { jobId: job.jobId, error: failureTextOf(error) })
        }
    }

    add(processor: FencedProcessor): void {
        const { queue, job } = processor
        if (this.handles(queue, job)) throw new JobsError({ code: JOBS_ERROR_CODES.ProcessorDuplicate, params: { queue, job } })
        this.#processors.set(keyOf(queue, job), processor)
        this.#queues.add({ queue, handle: (delivery) => this.run(delivery), letGo: () => this.#letGo() })
    }

    handles(queue: string, job: string): boolean {
        return this.#processors.has(keyOf(queue, job))
    }

    /** Runs one delivery. An answer without a deferral says that the job is over: done, or set aside. */
    async run(delivery: QueueDelivery): Promise<QueueHandling> {
        const processor = this.#processors.get(keyOf(delivery.queue, delivery.job))
        if (processor === undefined && this.#isYoung(delivery)) return { afterMs: UNKNOWN_JOB_WAIT_MS, reason: "no-processor" }
        const refusal = this.#refusalOf(processor, delivery)
        const answer = await this.#claim(delivery, processor, refusal)
        if (answer.state === "over") return undefined
        if (answer.state === "waits") return answer.deferral
        const { job } = answer
        if (answer.state === "unalerted") return this.#alert(job, answer.park, answer.standing)
        if (processor === undefined || refusal !== undefined) return this.#park(job, refusal?.failureClass ?? "config", refusal?.reason ?? "")
        this.#measure(job, delivery)
        const ladder = JOB_LADDERS[processor.definition.ladder]
        if (job.attempt > ladder.starts) return this.#park(job, "code", "every start ended with its worker, before the job could settle")
        return this.#start(processor, job, ladder)
    }

    async #start(processor: FencedProcessor, job: ClaimedJob, ladder: JobLadder): Promise<QueueHandling> {
        const { signal, stop, giveBack } = this.#keepClaim(job)
        const started = this.#host.clock.now().getTime()
        const acts = new BegunActs()
        try {
            if (signal.aborted) return this.#lost(job, started)
            await this.#runInside(startOf(job), () => underClaim({ jobId: job.jobId, token: job.fencingToken, acts }, () => processor.process(job, signal)))
            // nobody can tell a job that ended from one that stopped halfway because it was told to
            if (this.#closed) return this.#lost(job, started)
            await this.#claims.complete(writeOf(job))
            this.#tell({ ...startOf(job), outcome: "done", seconds: this.#secondsSince(started) })
            return undefined
        } catch (cause) {
            stop()
            if (signal.aborted) return this.#lost(job, started)
            if (!(cause instanceof JobNotNow)) return await this.#settleFailure(job, ladder, cause, started, giveBack)
            return acts.first === undefined ? await this.#putBack(job, cause, started) : await this.#settleFailure(job, ladder, new NotNowRefusedError(cause, acts.first), started, giveBack)
        } finally {
            stop()
        }
    }

    #isYoung({ dueAt }: QueueDelivery): boolean {
        return dueAt !== null && this.#host.clock.now().getTime() - dueAt < UNKNOWN_JOB_MS
    }

    #refusalOf(processor: FencedProcessor | undefined, delivery: QueueDelivery): Refusal | undefined {
        if (processor === undefined) return { failureClass: "config", reason: `no processor runs ${delivery.job} of ${delivery.queue}` }
        if (!processor.definition.guard(delivery.payload)) return { failureClass: "input", reason: `the payload of ${delivery.job} is refused by its guard` }
        return undefined
    }

    async #claim(delivery: QueueDelivery, processor: FencedProcessor | undefined, refusal: Refusal | undefined): Promise<ClaimAnswer> {
        const { queue, job, workspaceId, correlationId, payload, id } = delivery
        const limit = this.#options.workspaceConcurrency
        const resume = processor?.definition.resume
        try {
            return await this.#claims.claim({
                kind: queue,
                job,
                jobKey: jobKeyOf(id),
                resumeCount: resumeCountOf(id),
                workspaceId,
                workspaceLimit: workspaceId === null || refusal !== undefined ? null : (limit?.byQueue?.[queue] ?? limit?.default ?? DEFAULT_WORKSPACE_CONCURRENCY),
                personOnly: resume === "person",
                sweepPauseMaxSeconds: typeof resume === "object" ? resume.longestPauseMinutes * 60 : undefined,
                correlationId,
                payload,
                topic: processor === undefined || refusal !== undefined ? null : topicOf(processor.definition, payload, this.#host.logger),
            })
        } catch (cause) {
            return { state: "waits", deferral: this.#unrecorded(cause, { queue, job, id }) }
        }
    }

    /** The wait of a job from being due to its first start, which has the first token: a start that was given back counts as the first again. */
    #measure(job: ClaimedJob, delivery: QueueDelivery): void {
        if (job.fencingToken !== 1 || delivery.dueAt === null) return
        const { dueAt, queue } = delivery
        this.#guard(() => { this.#host.metrics.pickedUp(queue, this.#secondsSince(dueAt)) })
    }

    #secondsSince(at: number): number {
        return Math.max(0, this.#host.clock.now().getTime() - at) / 1000
    }

    /** Runs the work once, inside what the app measures with. Only the work says how it ended: a measure that fails, before it or after it, or that hides a failure of the work, changes nothing. */
    async #runInside(start: JobStart, work: () => Promise<void>): Promise<void> {
        const { metrics, logger } = this.#host
        const seen: { work?: Promise<void> } = {}
        const once = (): Promise<void> => {
            seen.work ??= work()
            return seen.work
        }
        try {
            await metrics.running?.(start, once)
        } catch (cause) {
            const failed = await seen.work?.then(() => undefined, (error: unknown) => ({ error }))
            if (failed?.error !== cause) logger.warn(JOBS_LOG_EVENTS.MetricsFailed, { error: failureTextOf(cause) })
        }
        await once()
    }

    #tell(run: JobRun): void {
        this.#guard(() => { this.#host.metrics.settled?.(run) })
    }

    /** Calls what the app measures with: a fault of it is a line in the log and nothing to the job. */
    #guard(measure: () => void): void {
        try {
            measure()
        } catch (cause) {
            this.#host.logger.warn(JOBS_LOG_EVENTS.MetricsFailed, { error: failureTextOf(cause) })
        }
    }

    /** The end of a start that found no place before it did anything. When it cannot be written the claim runs out and the start stays counted, as that of a worker that died. */
    async #putBack(job: ClaimedJob, { afterMs, reason }: JobNotNow, started: number): Promise<QueueHandling> {
        const { jobId, kind: queue, job: name } = job
        try {
            const since = await this.#claims.putBack({ ...writeOf(job), reason, nextTryAt: new Date(this.#host.clock.now().getTime() + afterMs) })
            this.#host.logger.info(JOBS_LOG_EVENTS.PutBack, { jobId, queue, job: name, reason, afterMs, since })
        } catch (error) {
            return isFencedOut(error) ? this.#lost(job, started) : this.#unrecorded(error, { queue, job: name, id: jobId })
        }
        this.#tell({ ...startOf(job), outcome: "put-back", seconds: this.#secondsSince(started) })
        return { afterMs, reason: "not-now" }
    }

    async #settleFailure(job: ClaimedJob, ladder: JobLadder, cause: unknown, started: number, giveBack: () => Promise<void>): Promise<QueueHandling> {
        const seconds = this.#secondsSince(started)
        if (isFencedOut(cause)) return this.#lost(job, started)
        const failureClass = classifyFailure(cause, DomainError)
        const pauseSeconds = failureClass === "transient" ? pauseAfter(ladder, job.attempt) : null
        // what failed may have been cut off by the stop, and a person need not hear of that: the next start tells
        if (pauseSeconds === null && this.#stopping) {
            await giveBack()
            return this.#lost(job, started)
        }
        if (pauseSeconds === null) return this.#park(job, failureClass, failureTextOf(cause), cause, seconds)
        this.#tell({ ...startOf(job), outcome: "retried", seconds, failureClass, cause })
        this.#host.logger.error(JOBS_LOG_EVENTS.DeliveryFailed, cause, { jobId: job.jobId, queue: job.kind, job: job.job, attempt: job.attempt })
        await this.#claims.fail({ ...writeOf(job), reason: failureTextOf(cause), nextTryAt: new Date(this.#host.clock.now().getTime() + pauseSeconds * 1000) }).catch((error: unknown) => {
            // the pause holds all the same, and the next claim finds the row as this start left it: a claim that runs out
            this.#host.logger.error(JOBS_LOG_EVENTS.FailureNotRecorded, error, { jobId: job.jobId })
        })
        return { afterMs: pauseSeconds * 1000, reason: "ladder" }
    }

    /**
     * The wait of a delivery whose claim or park could not be written. Only the database ends a job, so it has not ended: it comes back and spends none of the few tries the broker gives a
     * delivery that throws, whether the database is away or lacks a function. Each wait is an error in the log, for a job that can never be claimed waits without end.
     */
    #unrecorded(cause: unknown, fields: Readonly<Record<"queue" | "job" | "id", string>>): NonNullable<QueueHandling> {
        this.#host.logger.error(JOBS_LOG_EVENTS.DeliveryWaits, cause, fields)
        return { afterMs: UNRECORDED_WAIT_MS + randomInt(UNRECORDED_SPREAD_MS), reason: "unrecorded" }
    }

    /** The end of a start that says nothing of the job. */
    #lost(job: ClaimedJob, started: number): NonNullable<QueueHandling> {
        this.#tell({ ...startOf(job), outcome: "lost", seconds: this.#secondsSince(started) })
        return this.#fencedOut(job)
    }

    /** The wait when a newer worker owns the job, or this process stops: this one cannot say that the job is over, and the next claim can. */
    #fencedOut(job: ClaimedJob): NonNullable<QueueHandling> {
        this.#host.logger.warn(JOBS_LOG_EVENTS.FencedOut, { jobId: job.jobId })
        return { afterMs: FENCED_WAIT_MS, reason: "held" }
    }

    async #park(job: ClaimedJob, failureClass: FailureClass, reason: string, cause: unknown = new Error(reason), seconds = 0): Promise<QueueHandling> {
        const { jobId, kind, job: name } = job
        const park: JobPark = { failureClass, reason, build: this.#options.worker.build }
        this.#host.logger.error(JOBS_LOG_EVENTS.Parked, cause, { jobId, queue: kind, job: name, failureClass })
        let standing: ParkStanding
        try {
            const { alertDue, ...answer } = await this.#claims.park({ ...writeOf(job), ...park })
            this.#tell({ ...startOf(job), outcome: "parked", seconds, failureClass, cause })
            if (!alertDue) return undefined
            standing = answer
        } catch (error) {
            return isFencedOut(error) ? this.#fencedOut(job) : this.#unrecorded(error, { queue: kind, job: name, id: jobId })
        }
        return this.#alert(job, park, standing)
    }

    /** Raises the alert of a parked job, and only then writes that it was raised: whatever breaks in between, the delivery comes again and finds a parked job nobody was told of. */
    async #alert(job: ClaimedJob, park: JobPark, { givenUp, told }: ParkStanding): Promise<QueueHandling> {
        const { jobId, resumeCount } = job
        const waitsFor = this.#waitsFor(job, park)
        try {
            await this.#alerts.raise({ ...alertOf(job), ...park, kind: told ? "flow-given-up" : "flow-parked", triedAgain: !givenUp, ...(waitsFor === undefined ? {} : { waitsFor }), action: "resume" })
            await this.#claims.alerted(jobId, resumeCount)
            return undefined
        } catch (error) {
            this.#host.logger.error(JOBS_LOG_EVENTS.AlertFailed, error, { jobId })
            return { afterMs: ALERT_WAIT_MS + randomInt(ALERT_SPREAD_MS), reason: "alert" }
        }
    }

    /** What only a person can give the job: a word on the act whose answer was lost, or the press its declaration leaves to a person. */
    #waitsFor({ kind, job }: ClaimedJob, { reason }: JobPark): JobWaitsFor | undefined {
        if (reason.startsWith(JOBS_ERROR_CODES.EffectOutcomeUnknown)) return "outcome"
        return this.#processors.get(keyOf(kind, job))?.definition.resume === "person" ? "person" : undefined
    }

    #longRunning(): readonly LongRunningJobs[] {
        const oldest = new Map<string, LongRunningJobs>()
        for (const { job: { kind: queue, job }, started } of this.#long.values()) {
            const seconds = this.#secondsSince(started)
            if (seconds > (oldest.get(keyOf(queue, job))?.seconds ?? -1)) oldest.set(keyOf(queue, job), { queue, job, seconds })
        }
        const busy = new Set([...oldest.values()].map(({ queue }) => queue))
        return [...oldest.values(), ...this.#queues.worked().filter((queue) => !busy.has(queue)).map((queue) => ({ queue, seconds: 0 }))]
    }

    /** Tells once in the life of a job that it runs very long. One that could not be told is told after as many renewals more. */
    async #alertLong(job: ClaimedJob, seconds: number): Promise<void> {
        try {
            if (!(await this.#claims.longAlertDue(writeOf(job)))) return
            await this.#alerts.raise({ ...alertOf(job), kind: "flow-long", build: this.#options.worker.build, seconds, action: "look" })
            await this.#claims.longAlerted(job.jobId)
        } catch (error) {
            this.#host.logger.error(JOBS_LOG_EVENTS.AlertFailed, error, { jobId: job.jobId })
        }
    }

    /** Renews the claim every third of its time, so that a job which runs longer than its claim is not claimed a second time. Answers what stops it, what gives the start back, once, and the signal that fires when the claim is lost or let go of. */
    #keepClaim(job: ClaimedJob): { readonly signal: AbortSignal; readonly stop: () => void; readonly giveBack: () => Promise<void> } {
        const lost = new AbortController()
        const started = this.#host.clock.now().getTime()
        const beat: { cancel: () => void; running: boolean; renewals: number; telling: Promise<void> | undefined; back: Promise<void> | undefined } = { cancel: () => undefined, running: true, renewals: 0, telling: undefined, back: undefined }
        const renew = async (): Promise<void> => {
            try {
                const held = await this.#claims.heartbeat(writeOf(job))
                if (!held && beat.running) letGo()
                beat.renewals += 1
                if (beat.running && beat.renewals % LONG_AFTER_RENEWALS === 0) {
                    this.#long.set(job.jobId, { job, started })
                    // beside the renewals: an alert that takes long must not let the claim run out
                    beat.telling ??= this.#alertLong(job, this.#secondsSince(started)).finally(() => { beat.telling = undefined })
                    this.#host.logger.error(JOBS_LOG_EVENTS.StillRunning, undefined, { jobId: job.jobId, queue: job.kind, job: job.job, seconds: this.#secondsSince(started) })
                }
            } catch (cause) {
                this.#host.logger.error(JOBS_LOG_EVENTS.HeartbeatFailed, cause, { jobId: job.jobId })
            }
            next()
        }
        const next = (): void => {
            if (beat.running) beat.cancel = this.#host.timer.schedule(() => { void renew() }, Math.max(1, Math.floor(this.#options.worker.leaseMs / 3)))
        }
        const rest = (): void => {
            beat.running = false
            beat.cancel()
            this.#held.delete(release)
        }
        const letGo = (): void => {
            rest()
            lost.abort(new JobsError({ code: JOBS_ERROR_CODES.FencedOut, params: { jobId: job.jobId, token: job.fencingToken } }))
        }
        const giveBack = (): Promise<void> => {
            beat.back ??= this.#giveBack(job)
            return beat.back
        }
        const release = (): Promise<void> => {
            letGo()
            return giveBack()
        }
        this.#held.add(release)
        next()
        if (this.#closed) void release()
        return {
            signal: lost.signal,
            giveBack,
            stop: () => {
                rest()
                this.#long.delete(job.jobId)
            },
        }
    }
}
