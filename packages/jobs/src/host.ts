import { Logger } from "@nestjs/common"
import type { FactoryProvider, InjectionToken } from "@nestjs/common"

/** The data of one log line: plain values, never a payload text or a secret. */
export type JobsLogFields = Readonly<Record<string, unknown>>

/** Where the package logs; the event names are `JobsLogEvent` and `QueueLogEvent`. */
export interface JobsLogger {
    /** A normal event worth keeping. */
    info(event: string, fields?: JobsLogFields): void
    /** Something unexpected the service recovered from. */
    warn(event: string, fields?: JobsLogFields): void
    /** A failure with its cause. */
    error(event: string, cause: unknown, fields?: JobsLogFields): void
}

/** Where the package reads the time. */
export interface JobsClock {
    /** The current instant. */
    now(): Date
}

/** How the package waits. */
export interface JobsTimer {
    /** Schedules the callback once and answers what cancels it. */
    schedule(callback: () => void, delayMs: number): () => void
}

/** Runs the work of a delivery under the id of the request that caused it. */
export interface JobsCorrelation {
    /** Runs `work` under the id; its result and its failure pass through unchanged. */
    run<T>(correlationId: string, work: () => T): T
}

/** The jobs waiting or delayed in one queue. */
export interface QueueBacklogEntry {
    /** The queue. */
    readonly queue: string
    /** How many jobs wait in it. */
    readonly count: number
}

/** Reads the backlog when it is asked for, never on the path of a request. */
export type BacklogRead = () => Promise<readonly QueueBacklogEntry[]>

/** A start of a job as it begins. */
export interface JobStart {
    /** The queue. */
    readonly queue: string
    /** The name of the job inside the queue. */
    readonly job: string
    /** The id of the request that wrote it. */
    readonly correlationId: string
}

/** A start of a job that ended. */
export interface JobRun extends JobStart {
    /** Done; failed and tried again; put back because what it needs is full; failed and set aside; or lost, since another worker has the job or this process stops: only the next one to run it can say how it ends. */
    readonly outcome: "done" | "retried" | "put-back" | "parked" | "lost"
    /** How long it ran; 0 for a job that was set aside without a start. */
    readonly seconds: number
    /** Why it failed. */
    readonly failureClass?: "transient" | "input" | "code" | "config"
    /** What it failed with. */
    readonly cause?: unknown
}

/** How the jobs of one queue stand in the database. */
export interface JobsQueueState {
    /** The queue. */
    readonly queue: string
    /** Failed jobs set aside. */
    readonly parked: number
    /** Jobs whose last start was put back because what they need is full. They spend no try, so nothing sets them aside: only this number and the next say that they wait. */
    readonly putBack: number
    /** How long the one that waits longest is put back at every start. */
    readonly putBackOldestSeconds?: number
    /** Due jobs not yet handed to the broker. */
    readonly outboxPending: number
    /** How long the oldest of those is due. */
    readonly outboxOldestSeconds?: number
    /** How long the oldest due job waits for its first start, wherever it is. */
    readonly oldestWaitingSeconds?: number
}

/** How one schedule stands. */
export interface JobsScheduleState {
    /** The id of the scheduler. */
    readonly schedule: string
    /** When a tick of it last ended well, among the newest jobs; absent when none of them is one. */
    readonly lastSuccessAt?: Date
    /** How often it is due; absent for a cron line. */
    readonly everySeconds?: number
}

/** How the jobs of the queues a process works stand in the database. It is the same for every process that works them, so several processes are read as the greatest of them and never added up. */
export interface JobsState {
    /** Every queue the process works, then `UNWORKED_QUEUES`: the rows of the queues no process works, together. That one is left out while the broker does not say who works what. */
    readonly queues: readonly JobsQueueState[]
    readonly schedules: readonly JobsScheduleState[]
}

/** The jobs of one kind that run very long in this process; without `job`, a queue it works in which none does. */
export interface LongRunningJobs {
    /** The queue. */
    readonly queue: string
    /** The job inside the queue; absent while no job of the queue runs very long. */
    readonly job?: string | undefined
    /** How long the oldest of them has run, or 0. */
    readonly seconds: number
}

/** What an app measures of its jobs. A failure of it never reaches a job. */
export interface JobsMetrics {
    /** A job was started for the first time this many seconds after it was due. */
    pickedUp(queue: string, seconds: number): void
    /** Hands over the read of the backlog of the queues this process works, once, when the workers start. */
    backlog(read: BacklogRead): void
    /** A start ended. */
    settled?(run: JobRun): void
    /** Runs the work of a start, as inside a span of a trace; it answers and throws what the work does. */
    running?<T>(start: JobStart, work: () => Promise<T>): Promise<T>
    /** Hands over the read of how the jobs stand in the database, once, when the workers start. */
    state?(read: () => Promise<JobsState>): void
    /** Hands over the read of the jobs of this process that have run for twenty of their leases, once, before the workers start. It names every queue the process works, so that a queue that is missing is one nobody measures. */
    longRunning?(read: () => readonly LongRunningJobs[]): void
}

/** What the app gives the package to work with. */
export interface JobsHost {
    readonly logger: JobsLogger
    readonly clock: JobsClock
    readonly timer: JobsTimer
    readonly correlation: JobsCorrelation
    readonly metrics: JobsMetrics
}

/** The tokens of the app's own providers for the parts of `JobsHost`; a part that is not named takes its default. */
export type JobsHostTokens = { readonly [Part in keyof JobsHost]?: InjectionToken }

/** Injection token of the `JobsHost`. */
export const JOBS_HOST: unique symbol = Symbol.for("@starci/jobs/host")

const nest = new Logger("Jobs")

const line = (event: string, fields: JobsLogFields | undefined): string => (fields === undefined ? event : `${event} ${JSON.stringify(fields)}`)

/** The defaults: the Nest logger, the system clock and timer, no correlation scope and no metrics. */
export const DEFAULT_HOST: JobsHost = {
    logger: {
        info: (event, fields) => { nest.log(line(event, fields)) },
        warn: (event, fields) => { nest.warn(line(event, fields)) },
        error: (event, cause, fields) => { nest.error(`${line(event, fields)}: ${cause instanceof Error ? cause.message : String(cause)}`, cause instanceof Error ? cause.stack : undefined) },
    },
    clock: { now: () => new Date() },
    timer: {
        schedule: (callback, delayMs) => {
            const handle = setTimeout(callback, delayMs)
            return () => { clearTimeout(handle) }
        },
    },
    correlation: { run: (_correlationId, work) => work() },
    metrics: { pickedUp: () => undefined, backlog: () => undefined },
}

const PARTS = ["logger", "clock", "timer", "correlation", "metrics"] as const

/** Provides the `JobsHost` from the tokens the app names. */
export const hostProvider = (tokens: JobsHostTokens = {}): FactoryProvider<JobsHost> => {
    const named = PARTS.flatMap((part) => {
        const token = tokens[part]
        return token === undefined ? [] : [{ part, token }]
    })
    return {
        provide: JOBS_HOST,
        useFactory: (...values: unknown[]): JobsHost => ({ ...DEFAULT_HOST, ...Object.fromEntries(named.map(({ part }, index) => [part, values[index]])) }),
        inject: named.map(({ token }) => token),
    }
}
