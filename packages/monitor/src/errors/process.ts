import type { CaptureOutcome, ErrorReporter } from "../ports.ts"
import type { ProcessErrorReporter } from "./reporter.ts"

/** A reporter that may be able to send while the process dies. */
export type WatchingReporter = ErrorReporter & Partial<Pick<ProcessErrorReporter, "captureLast">>

/** The part of `process` this file listens to. */
export type WatchedProcess = Pick<NodeJS.Process, "on" | "off" | "listenerCount">

/**
 * Tells of the error that ends the process, a rejection nobody took included. It only watches (`uncaughtExceptionMonitor`): what Node prints
 * and the code it ends with stay as they are. Where the app has a listener of its own and lives on, nothing stands still for the event.
 * Answers the function that stops watching.
 */
export const watchProcess = (reporter: WatchingReporter, told: (outcome: CaptureOutcome) => void = () => undefined, watched: WatchedProcess = process): (() => void) => {
    const listener = (cause: unknown): void => {
        const livesOn = watched.listenerCount("uncaughtException") > 0
        const last = livesOn ? undefined : reporter.captureLast?.(cause)
        told(last ?? reporter.capture(cause, { source: "process" }))
    }
    watched.on("uncaughtExceptionMonitor", listener)
    return () => { watched.off("uncaughtExceptionMonitor", listener) }
}
