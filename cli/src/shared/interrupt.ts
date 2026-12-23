import { AsyncLocalStorage } from "node:async_hooks"
import { Refusal } from "./errors.js"

/**
 * Ctrl+C for a process whose work is spread over many children. Windows starts a child without a console, so the key never reaches it, and a process that just
 * exits leaves its children running and their rows `running`. Inside `interruptible` the first signal ends every child instead (exec.ts), each command then ends
 * its own record, and the work is refused with RUN_INTERRUPTED once all of them have; a second signal exits at once.
 */

/** The exit code of an interrupted command, the shell's own for Ctrl+C. */
export const EXIT_INTERRUPTED = 130

/** The `reason` of a run and of a step an interruption ended. */
export const INTERRUPTED = "interrupted"

const scope = new AsyncLocalStorage<AbortSignal>()
let open = 0

/** What aborts when the user interrupts; undefined outside `interruptible`. */
export const interruption = (): AbortSignal | undefined => scope.getStore()

/** Whether the work this is called from was interrupted. */
export const wasInterrupted = (): boolean => scope.getStore()?.aborted === true

/** Whether an `interruptible` of this process unwinds on a signal: another handler then leaves the exit to it. */
export const unwindsOnInterrupt = (): boolean => open > 0

/** Refuses RUN_INTERRUPTED once the work was interrupted: nothing new may start. */
export const assertNotInterrupted = (): void => {
    if (wasInterrupted()) throw new Refusal("RUN_INTERRUPTED", "interrupted; every child it started has ended", EXIT_INTERRUPTED)
}

// Windows delivers SIGINT (Ctrl+C), SIGBREAK (Ctrl+Break) and SIGHUP (the console closed), and never SIGTERM.
const SIGNALS: readonly NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP", ...(process.platform === "win32" ? (["SIGBREAK"] as const) : [])]

/** Runs `work` under one interruption, and refuses when it was interrupted, whatever the work came to. Work inside another shares that one's. */
export const interruptible = async <T>(work: () => Promise<T>): Promise<T> => {
    if (scope.getStore() !== undefined) return work()
    const controller = new AbortController()
    const onSignal = (): void => {
        if (controller.signal.aborted) process.exit(EXIT_INTERRUPTED)
        controller.abort()
    }
    for (const signal of SIGNALS) process.on(signal, onSignal)
    open += 1
    try {
        return await scope.run(controller.signal, async () => {
            const value = await work()
            assertNotInterrupted()
            return value
        })
    } finally {
        open -= 1
        for (const signal of SIGNALS) process.off(signal, onSignal)
    }
}
