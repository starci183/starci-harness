import type { CaptureOutcome, ErrorReporter } from "../ports.ts"
import type { ProcessErrorReporter } from "./reporter.ts"

/** A reporter that may be able to send while the process dies. */
export type WatchingReporter = ErrorReporter & Partial<Pick<ProcessErrorReporter, "captureLast">>

/** The part of `process` this file listens to. */
export type WatchedProcess = Pick<NodeJS.Process, "on" | "off" | "listeners">

/** A listener to `uncaughtException` that ends the process itself, such as one that waits for the output first, carries this mark set to true. */
const ENDS_PROCESS = Symbol.for("starci.ends-process")

/**
 * Tells of the error that ends the process, a rejection nobody took included. It only watches (`uncaughtExceptionMonitor`): what Node prints
 * and the code it ends with stay as they are. Where the app has a listener of its own and lives on (one without the mark above), nothing stands still for the event.
 * It stands still once: an error that follows, while the process is still ending, is sent in passing.
 * Answers the function that stops watching.
 */
export const watchProcess = (reporter: WatchingReporter, told: (outcome: CaptureOutcome) => void = () => undefined, watched: WatchedProcess = process): (() => void) => {
    let saidLastWord = false
    const listener = (cause: unknown): void => {
        const livesOn = watched.listeners("uncaughtException").some((one) => Reflect.get(one, ENDS_PROCESS) !== true)
        const last = livesOn || saidLastWord ? undefined : reporter.captureLast?.(cause)
        saidLastWord ||= last !== undefined
        told(last ?? reporter.capture(cause, { source: "process" }))
    }
    watched.on("uncaughtExceptionMonitor", listener)
    return () => { watched.off("uncaughtExceptionMonitor", listener) }
}
