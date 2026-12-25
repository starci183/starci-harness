const WINDOW_MS = 60_000

/** How many faults may leave in one minute. */
export interface LimiterOptions {
    /** Of all kinds together. */
    readonly perMinute: number
    /** Of one kind, so that a storm of one fault does not take the place of the others. */
    readonly perFault: number
    readonly now: () => number
}

/** Says whether one more fault of this kind may leave. It remembers at most `perMinute` kinds, for a minute. */
export type Limiter = (fault: string) => boolean

/** Limits a storm at its source. */
export const createLimiter = ({ perMinute, perFault, now }: LimiterOptions): Limiter => {
    let since = now()
    let left = perMinute
    const taken = new Map<string, number>()
    return (fault) => {
        const at = now()
        if (at - since >= WINDOW_MS || at < since) {
            since = at
            left = perMinute
            taken.clear()
        }
        const before = taken.get(fault) ?? 0
        if (left === 0 || before >= perFault) return false
        left -= 1
        taken.set(fault, before + 1)
        return true
    }
}
