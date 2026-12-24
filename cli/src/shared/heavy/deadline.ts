/**
 * The budget of a heavy command: how long it may go without working. A command on a busy host may take an hour and still get there, so no clock ends one that
 * works; one that hangs uses no processor time and says nothing, and is ended after its budget. Only a smoke has a clock (smoke.ts).
 */

/** The processor time, in ms, that is work: under it are the timers of a process that waits. */
const WORK_MS = 100

/** How many times in a row a host has to leave the question open before it counts as one that tells nothing: a loaded one misses a reading, and that proves no idleness. */
const UNANSWERED = 10

/** What the watch reads of the process tree of the command. */
export interface WorkMeter {
    /** The processor time the tree was seen to use so far, in ms. */
    readonly work: () => number
    /** Takes a reading now; false when the host gave none. */
    readonly look: () => Promise<boolean>
}

/** The watch over one running command. */
export interface WorkWatch {
    /** It printed something, which is work too: the client of a daemon uses no processor time of its own while the daemon works for it. */
    readonly output: () => void
    /** Whether the watch ended it. */
    readonly stopped: () => boolean
    readonly end: () => void
}

/**
 * Calls `stop` once the command neither used `WORK_MS` of processor time nor printed anything for `budgetMs`. A reading is taken right before, so that nothing is
 * ended on an old one, and without an answer it is asked again; where the host gives none at all (`UNANSWERED`), only the output is known of it. `everyMs` is how often the readings come.
 */
export const watchWork = (budgetMs: number, everyMs: number, meter: WorkMeter, stop: () => void): WorkWatch => {
    let counted = 0
    let last = Date.now()
    let stopped = false
    let looking = false
    let unanswered = 0
    const idle = (): boolean => {
        const used = meter.work()
        if (used - counted >= WORK_MS) {
            counted = used
            last = Date.now()
        }
        return Date.now() - last >= budgetMs
    }
    const check = async (): Promise<void> => {
        if (looking || !idle()) return
        looking = true
        unanswered = (await meter.look().catch(() => false)) ? 0 : unanswered + 1
        looking = false
        if (ended || !idle() || (unanswered > 0 && unanswered < UNANSWERED)) return
        end()
        stopped = true
        stop()
    }
    let ended = false
    const timer = setInterval(() => { void check() }, Math.max(50, Math.min(everyMs, budgetMs / 4)))
    const end = (): void => {
        ended = true
        clearInterval(timer)
    }
    return { output: () => { last = Date.now() }, stopped: () => stopped, end }
}

/** What a command ended by the watch says of it, on its stderr. */
export const idleNote = (budgetMs: number): string => `ended after ${String(Math.round(budgetMs / 1000))}s without working (no processor time, no output); the process tree was killed`
