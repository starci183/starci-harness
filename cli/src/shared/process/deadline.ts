import type { WorkMeter } from "./work.js"

/**
 * The time budget of a command: how long it may go without working. A command on a busy host may take an hour and still get there, so no clock ends one that
 * works; one that hangs uses no processor time and says nothing, and is ended after its budget.
 */

/** The processor time, in ms, that is work: under it are the timers of a process that waits. */
const WORK_MS = 100

/** How many times in a row a host has to leave the question open before it counts as one that tells nothing: a loaded one misses a reading, and that proves no idleness. */
const UNANSWERED = 10

/** The longest time between two looks. The first look comes after it, so a command that ends soon is never looked at, and no reader of the process table starts for it. */
const LOOK_MS = 30_000

/** The watch over one running command. */
export interface WorkWatch {
    /** It printed something, which is work too: the client of a daemon uses no processor time of its own while the daemon works for it. */
    readonly output: () => void
    /** Whether the watch ended it. */
    readonly stopped: () => boolean
    readonly end: () => void
}

/**
 * Calls `stop` once the command neither used `WORK_MS` of processor time nor printed anything for `budgetMs`. Each look takes a reading of its own, so nothing is
 * ended on an old one; where the host gives none at all (`UNANSWERED`), only the output is known of it.
 */
export const watchWork = (budgetMs: number, meter: WorkMeter, stop: () => void): WorkWatch => {
    let counted = 0
    let last = Date.now()
    let stopped = false
    let looking = false
    let ended = false
    let unanswered = 0
    const look = async (): Promise<void> => {
        if (looking) return
        looking = true
        const used = await meter()
        looking = false
        unanswered = used === undefined ? unanswered + 1 : 0
        if (used !== undefined && used - counted >= WORK_MS) {
            counted = used
            last = Date.now()
        }
        if (ended || Date.now() - last < budgetMs || (unanswered > 0 && unanswered < UNANSWERED)) return
        end()
        stopped = true
        stop()
    }
    const timer = setInterval(() => { void look() }, Math.max(50, Math.min(LOOK_MS, budgetMs / 4)))
    const end = (): void => {
        ended = true
        clearInterval(timer)
    }
    return { output: () => { last = Date.now() }, stopped: () => stopped, end }
}

/** What a command ended by the watch says of it, on its stderr. */
export const idleNote = (budgetMs: number): string => `ended after ${String(Math.round(budgetMs / 1000))}s without working (no processor time, no output); the process tree was killed`
