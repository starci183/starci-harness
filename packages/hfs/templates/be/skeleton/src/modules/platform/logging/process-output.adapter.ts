import type { Writable } from "node:stream"
import { LoggingLogEvent } from "./logging.log-events"
import type { Logger } from "./logging.port"

/**
 * The output of the process. On Linux a pipe is written without waiting: what its reader has not taken yet stands in memory, and it is
 * lost when the process ends. So while the process runs nothing ever waits for the reader; the memory that waits for it is bounded; and
 * the end of the process waits, for a bounded time, until what is held has been handed to the system.
 */

/** How much one stream may hold for its reader before further lines are dropped (characters waiting, about 16 MB). */
export const BACKLOG_BYTES: number = 16 * 1024 * 1024

/** How long the end of the process waits for the reader: under the grace period a platform gives before it kills. */
export const DRAIN_MS: number = 5_000

/**
 * The mark of an `uncaughtException` listener that ends the process. A reporter reads it (`@starci/monitor` 0.1.2): without it any listener
 * means the process lives on, and the error that ends it is sent in passing and lost with the process.
 */
export const ENDS_PROCESS: unique symbol = Symbol.for("starci.ends-process")

/** Stops new work at a crash: the app's close. */
export type StopWork = () => Promise<unknown>

/** The bound of a wait for the output. */
export type DrainDeadline = () => AbortSignal

/** The stop signals and the exit status each stands for. */
const STOP_SIGNALS = [
    ["SIGTERM", 143],
    ["SIGINT", 130],
] as const

/** What this file needs of the running process; `process` is one. */
export interface ProcessHost {
    /** The id a signal is sent back to. */
    readonly pid: number
    /** Where the info lines go; its end is waited for. */
    readonly stdout: Writable
    /** Where the warn and error lines go; its end is waited for. */
    readonly stderr: Writable
    /** Listens for a signal or for an uncaught error, which keeps the process from ending on its own. */
    on(event: string, listener: (cause: unknown, origin: unknown) => void): unknown
    /** Gives a signal back its default effect once the output is out. */
    removeListener(event: string, listener: (cause: unknown, origin: unknown) => void): unknown
    /** How many listen for a signal: more than one means the shutdown hooks have not run yet. */
    listenerCount(event: string): number
    /** Sends the stop signal again. */
    kill(pid: number, signal: string): unknown
    /** Ends the process with a status. */
    exit(code: number): unknown
}

/**
 * Says for each line whether `stream` still takes it. Over BACKLOG_BYTES it does not, and the line is counted; `report` gets the count
 * once the reader has taken everything that waited.
 */
export const backlogGate = (stream: Writable, report: (lost: number) => void): (() => boolean) => {
    let lost = 0
    return () => {
        if (stream.writableLength <= BACKLOG_BYTES) return true
        if (lost === 0) {
            stream.once("drain", () => {
                const count = lost
                lost = 0
                report(count)
            })
        }
        lost += 1
        return false
    }
}

/** Settles once the stream has handed the system everything written before this call, or failed to. */
const flushed = (stream: Writable): Promise<void> =>
    new Promise((resolve) => {
        if (stream.writableLength === 0) resolve()
        else stream.write("", () => resolve())
    })

/** Settles when the deadline passes, or at once when it already has. */
const passed = (deadline: AbortSignal): Promise<void> =>
    new Promise((resolve) => {
        if (deadline.aborted) resolve()
        else deadline.addEventListener("abort", () => resolve(), { once: true })
    })

/** Waits until both streams of the process are drained, or until the deadline. */
const drained = async (host: ProcessHost, deadline: AbortSignal): Promise<void> => {
    await Promise.race([Promise.all([flushed(host.stdout), flushed(host.stderr)]), passed(deadline)])
}

/**
 * Makes the end of the process wait for its output; main.ts calls it once. An uncaught error or rejection is logged, `stopWork` is
 * started so that no new work is taken (the app's close: the listener and the job workers), and the process exits 1 once both are done.
 * A stop signal is acted on only when no one else listens for it any more: the shutdown hooks of the framework run first, then send the
 * signal again. `deadline` is the bound of the wait.
 */
export const drainOutputAtExit = (
    logger: Logger,
    stopWork: StopWork = () => Promise.resolve(),
    host: ProcessHost = process,
    deadline: DrainDeadline = () => AbortSignal.timeout(DRAIN_MS),
): void => {
    let crashing = false
    const crashed = (cause: unknown, origin: unknown): void => {
        // The logger writes a cause once; this line says that the process ends, whoever logged the error before.
        logger.warn(LoggingLogEvent.ProcessEnding, { origin })
        logger.error(LoggingLogEvent.ProcessCrashed, cause, { origin })
        if (crashing) return
        crashing = true
        const bound = deadline()
        const stopped = Promise.race([
            stopWork().catch((error: unknown) => logger.error(LoggingLogEvent.ProcessCrashed, error)),
            passed(bound),
        ])
        void stopped.then(() => drained(host, bound)).then(() => host.exit(1))
    }
    host.on("uncaughtException", Object.assign(crashed, { [ENDS_PROCESS]: true }))
    for (const [signal, status] of STOP_SIGNALS) {
        const last = (): void => {
            if (host.listenerCount(signal) > 1) return
            void drained(host, deadline()).then(() => {
                host.removeListener(signal, last)
                host.kill(host.pid, signal)
                // The first process of a container is not ended by a signal it sends itself.
                host.exit(status)
            })
        }
        host.on(signal, last)
    }
}
