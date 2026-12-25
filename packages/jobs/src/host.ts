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

/** What an app measures of its jobs. */
export interface JobsMetrics {
    /** A job was started for the first time this many seconds after it was due. */
    pickedUp(queue: string, seconds: number): void
    /** Hands over the read of the backlog of the queues this process works, once, when the workers start. */
    backlog(read: BacklogRead): void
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
