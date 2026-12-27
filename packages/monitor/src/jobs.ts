import { JOBS_CATALOG } from "./metrics/catalog.ts"
import type { MetricsRegistry } from "./metrics/registry.ts"
import type { ErrorContext, GaugeSample, Tracer } from "./ports.ts"
import type { QuietLog } from "./host.ts"
import { runInScope } from "./scope.ts"
import { parentOf } from "./traces/parent.ts"

/** Injection token of the `JobsMetrics` a queue reports to; `@starci/jobs` takes it as `host.metrics`. */
export const JOBS_METRICS: unique symbol = Symbol.for("@starci/monitor/jobs")

/** A start of a job as it begins. */
export interface JobStart {
    readonly queue: string
    readonly job: string
    readonly correlationId?: string | undefined
}

/** A start of a job that ended. */
export interface JobRun extends JobStart {
    /** Done; failed and tried again; put back because what it needs is full; failed and set aside; or taken over by another worker. */
    readonly outcome: "done" | "retried" | "put-back" | "parked" | "lost"
    /** How long it ran. */
    readonly seconds: number
    readonly failureClass?: "transient" | "input" | "code" | "config" | undefined
    /** What it failed with. */
    readonly cause?: unknown
}

/** The jobs waiting in one queue of the broker. */
export interface JobsBacklogEntry {
    readonly queue: string
    readonly count: number
}

/** How one queue stands in the database. */
export interface JobsQueueState {
    readonly queue: string
    readonly parked: number
    /** Jobs that wait because what they need is full; absent from a queue that does not count them. */
    readonly putBack?: number | undefined
    readonly putBackOldestSeconds?: number | undefined
    readonly outboxPending: number
    readonly outboxOldestSeconds?: number | undefined
    readonly oldestWaitingSeconds?: number | undefined
}

/** How one schedule stands. */
export interface JobsScheduleState {
    readonly schedule: string
    readonly lastSuccessAt?: Date | undefined
    /** How often it is due, when that is known. */
    readonly everySeconds?: number | undefined
}

/** How the jobs stand in the database. */
export interface JobsState {
    readonly queues: readonly JobsQueueState[]
    readonly schedules?: readonly JobsScheduleState[] | undefined
}

/** The jobs of one kind that run very long in this process: how long the oldest of them has run; without `job` and with 0, a queue in which none does. */
export interface LongRunningJobs {
    readonly queue: string
    readonly job?: string | undefined
    readonly seconds: number
}

/** What a queue tells of its jobs. Nothing here throws by itself. */
export interface JobsMetrics {
    /** A job was started for the first time this many seconds after it was due. */
    pickedUp(queue: string, seconds: number): void
    /** A start ended. */
    settled(run: JobRun): void
    /** Runs a start inside the trace of the request that wrote the job; its answer and its failure pass through unchanged. */
    running<T>(start: JobStart, work: () => Promise<T>): Promise<T>
    /** Hands over the read of the broker's queues, once, when the workers start. */
    backlog(read: () => Promise<readonly JobsBacklogEntry[]>): void
    /** Hands over the read of the jobs in the database, once, when the workers start. */
    state(read: () => Promise<JobsState>): void
    /** Hands over the read of the jobs of this process that run very long, once, before the workers start. */
    longRunning(read: () => readonly LongRunningJobs[]): void
}

/** Hands a fault to the reporter. */
export type CaptureJob = (cause: unknown, context: ErrorContext) => void

/** The number of seconds an answer of the database is used for: every gauge of the queues and schedules asks for the same read. */
const SHARED_MS = 5000

/** Makes the series, the spans and the reports of a queue. */
export class MonitorJobs implements JobsMetrics {
    readonly #registry: MetricsRegistry
    readonly #tracer: Tracer
    readonly #log: QuietLog
    readonly #capture: CaptureJob
    readonly #now: () => number

    constructor(registry: MetricsRegistry, tracer: Tracer, log: QuietLog, capture: CaptureJob, now: () => number) {
        this.#registry = registry
        this.#tracer = tracer
        this.#log = log
        this.#capture = capture
        this.#now = now
    }

    pickedUp(queue: string, seconds: number): void {
        this.#log.guard("jobs", () => { this.#registry.observe(JOBS_CATALOG.pickup.definition.name, { queue }, seconds) })
    }

    settled({ queue, job, outcome, seconds, correlationId, failureClass, cause }: JobRun): void {
        this.#log.guard("jobs", () => {
            this.#registry.observe(JOBS_CATALOG.duration.definition.name, { queue, job_type: job, outcome }, seconds)
            if (outcome === "retried") this.#registry.count(JOBS_CATALOG.retries.definition.name, { queue }, 1)
            if (outcome === "lost") this.#registry.count(JOBS_CATALOG.leaseLost.definition.name, { queue }, 1)
            // a fault that may pass is told once it did not; a fault of the code is told at once
            const told = outcome === "parked" || (outcome === "retried" && failureClass !== "transient")
            if (told && cause !== undefined) this.#capture(cause, { source: "job", name: job, queue, ...(correlationId === undefined ? {} : { correlationId }) })
        })
    }

    async running<T>({ queue, job, correlationId }: JobStart, work: () => Promise<T>): Promise<T> {
        const span = this.#tracer.start({
            name: `${queue} ${job}`,
            kind: "consumer",
            attributes: { "messaging.destination.name": queue },
            ...(correlationId === undefined ? {} : { parent: parentOf(correlationId) }),
        })
        const scope = { tracer: this.#tracer, ...(correlationId === undefined ? {} : { correlationId }) }
        try {
            const answer = await runInScope(scope, () => this.#tracer.run(span, work))
            span.end()
            return answer
        } catch (cause) {
            span.end(true)
            throw cause
        }
    }

    backlog(read: () => Promise<readonly JobsBacklogEntry[]>): void {
        this.#registry.read(JOBS_CATALOG.backlog.definition.name, async () => (await read()).map(({ queue, count }) => ({ labels: { queue }, value: count })))
    }

    longRunning(read: () => readonly LongRunningJobs[]): void {
        this.#registry.read(JOBS_CATALOG.longRunning.definition.name, () => Promise.resolve(read().map(({ queue, job, seconds }) => ({ labels: { queue, job_type: job ?? "none" }, value: seconds }))))
    }

    state(read: () => Promise<JobsState>): void {
        const shared = this.#shared(read)
        const ofQueues = (name: string, value: (state: JobsQueueState) => number | undefined): void => {
            this.#registry.read(name, async () => (await shared()).queues.flatMap((state) => sample({ queue: state.queue }, value(state))))
        }
        ofQueues(JOBS_CATALOG.parked.definition.name, ({ parked }) => parked)
        ofQueues(JOBS_CATALOG.putBack.definition.name, ({ putBack }) => putBack)
        ofQueues(JOBS_CATALOG.putBackOldest.definition.name, ({ putBackOldestSeconds }) => putBackOldestSeconds)
        ofQueues(JOBS_CATALOG.outboxPending.definition.name, ({ outboxPending }) => outboxPending)
        ofQueues(JOBS_CATALOG.outboxOldest.definition.name, ({ outboxOldestSeconds }) => outboxOldestSeconds)
        ofQueues(JOBS_CATALOG.oldestWaiting.definition.name, ({ oldestWaitingSeconds }) => oldestWaitingSeconds)
        const ofSchedules = (name: string, value: (state: JobsScheduleState) => number | undefined): void => {
            this.#registry.read(name, async () => ((await shared()).schedules ?? []).flatMap((state) => sample({ schedule: state.schedule }, value(state))))
        }
        ofSchedules(JOBS_CATALOG.scheduleSuccess.definition.name, ({ lastSuccessAt }) => (lastSuccessAt === undefined ? undefined : lastSuccessAt.getTime() / 1000))
        ofSchedules(JOBS_CATALOG.scheduleInterval.definition.name, ({ everySeconds }) => everySeconds)
    }

    /** One answer for the gauges of one scrape. */
    #shared(read: () => Promise<JobsState>): () => Promise<JobsState> {
        let asked = Number.NEGATIVE_INFINITY
        let answer: Promise<JobsState> | undefined
        return () => {
            if (answer === undefined || this.#now() - asked > SHARED_MS) {
                asked = this.#now()
                answer = read()
            }
            return answer
        }
    }
}

const sample = (labels: Readonly<Record<string, string>>, value: number | undefined): readonly GaugeSample[] => (value === undefined ? [] : [{ labels, value }])
