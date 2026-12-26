import { AsyncLocalStorage } from "node:async_hooks"
import { Logger } from "@nestjs/common"

/** Where the package writes its few lines: the logger of the app, by its own port. */
export interface MonitorLogger {
    /** A normal event worth keeping. */
    info(event: string, fields?: Readonly<Record<string, unknown>>): void
    /** Something the service goes on without. */
    warn(event: string, fields?: Readonly<Record<string, unknown>>): void
}

/** The names of the lines. */
export const MONITOR_LOG_EVENTS = {
    /** The metrics are served. */
    ServerStarted: "monitor.server-started",
    /** The port of the metrics could not be taken: the app runs without them. */
    ServerFailed: "monitor.server-failed",
    /** The metrics could not be written out. */
    ScrapeFailed: "monitor.scrape-failed",
    /** A gauge was left out of an answer: its read failed or took too long. */
    ReadFailed: "monitor.read-failed",
    /** A metric is used that `register` does not name. */
    MetricUnknown: "monitor.metric-unknown",
    /** A part of the package failed; what it watched went on. */
    PartFailed: "monitor.part-failed",
} as const

const nest = new Logger("Monitor")

const line = (event: string, fields: Readonly<Record<string, unknown>> | undefined): string => (fields === undefined ? event : `${event} ${JSON.stringify(fields)}`)

/** The logger of Nest, for an app that names none. */
export const NEST_LOGGER: MonitorLogger = {
    info: (event, fields) => { nest.log(line(event, fields)) },
    warn: (event, fields) => { nest.warn(line(event, fields)) },
}

const MINUTE = 60_000

/** Writes one line a minute at most for each event: a monitor that is ill must not fill the log. */
export class QuietLog {
    readonly #logger: MonitorLogger
    readonly #now: () => number
    readonly #last = new Map<string, number>()

    constructor(logger: MonitorLogger, now: () => number) {
        this.#logger = logger
        this.#now = now
    }

    /** Writes the line unless the same event was written within a minute. */
    warn(event: string, fields?: Readonly<Record<string, unknown>>): void {
        const now = this.#now()
        const last = this.#last.get(event)
        if (last !== undefined && now - last < MINUTE) return
        this.#last.set(event, now)
        try {
            this.#logger.warn(event, fields)
        } catch {
            // the logger of the app is broken, and this is not the place that can say so
        }
    }

    /** Runs a piece of monitoring. A failure of it ends here and never reaches what is watched. */
    guard(part: string, work: () => void): void {
        try {
            work()
        } catch (cause) {
            this.warn(MONITOR_LOG_EVENTS.PartFailed, { part, error: textOf(cause) })
        }
    }
}

// both ways: `instanceof` knows a DOMException (an abort, a time limit), the tag knows an error of another realm (a test runner's world, a worker)
const isError = (cause: unknown): cause is Error => cause instanceof Error || Object.prototype.toString.call(cause) === "[object Error]"

/** The text of a failure of the package itself, for its line in the log. */
export const textOf = (cause: unknown): string => (isError(cause) ? `${cause.name}: ${cause.message}`.slice(0, 300) : "unknown failure")

const CODE = /^[A-Z][A-Z0-9_]{1,63}$/u

/** The code of a failure of the system (`EACCES`, `EADDRINUSE`): it is what tells why. */
export const codeOf = (cause: unknown): string => {
    const code: unknown = typeof cause === "object" && cause !== null ? Reflect.get(cause, "code") : undefined
    return typeof code === "string" && CODE.test(code) ? code : "unknown"
}

const quiet = new AsyncLocalStorage<true>()

/** Runs work whose calls are neither measured nor traced: a sender does not watch itself. */
export const quietly = <T>(work: () => T): T => quiet.run(true, work)

/** True inside `quietly`. */
export const isQuiet = (): boolean => quiet.getStore() === true
