import { Refusal } from "./errors.js"

/**
 * Ctrl+C for a process that started others. Windows starts a child without a console, and elsewhere a child leads a group of its own, so the key never reaches it,
 * and a process that just exits leaves its children running and their rows `running`. While something `interruptible` is under way the first signal ends every
 * child instead (exec.ts), each command then ends its own record, and the work is refused with RUN_INTERRUPTED once all of them have; a second signal exits at
 * once. A process is interrupted once: whatever its work does with that refusal, nothing interruptible starts in it again.
 */

/** The exit code of an interrupted command, the shell's own for Ctrl+C. */
export const EXIT_INTERRUPTED = 130

/** The `reason` of a run and of a step an interruption ended. */
export const INTERRUPTED = "interrupted"

const stop = new AbortController()
/** How many `interruptible` are under way. */
let open = 0

/** What aborts when the user interrupts; undefined while nothing `interruptible` is under way. */
export const interruption = (): AbortSignal | undefined => (open > 0 ? stop.signal : undefined)

/** Whether this process was interrupted. */
export const wasInterrupted = (): boolean => stop.signal.aborted

/** Whether an `interruptible` of this process unwinds on a signal: another handler then leaves the exit to it. */
export const unwindsOnInterrupt = (): boolean => open > 0

/** Refuses RUN_INTERRUPTED once the process was interrupted: nothing new may start. */
export const assertNotInterrupted = (): void => {
    if (wasInterrupted()) throw new Refusal("RUN_INTERRUPTED", "interrupted; every child it started has ended", EXIT_INTERRUPTED)
}

// Windows delivers SIGINT (Ctrl+C), SIGBREAK (Ctrl+Break) and SIGHUP (the console closed), and never SIGTERM.
const SIGNALS: readonly NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP", ...(process.platform === "win32" ? (["SIGBREAK"] as const) : [])]

const onSignal = (): void => {
    if (wasInterrupted()) process.exit(EXIT_INTERRUPTED)
    stop.abort()
}

/** Runs `work`, and refuses when the process was interrupted, whatever the work came to. */
export const interruptible = async <T>(work: () => Promise<T>): Promise<T> => {
    if (open === 0) for (const signal of SIGNALS) process.on(signal, onSignal)
    open += 1
    try {
        const value = await work()
        assertNotInterrupted()
        return value
    } finally {
        open -= 1
        if (open === 0) for (const signal of SIGNALS) process.off(signal, onSignal)
    }
}
