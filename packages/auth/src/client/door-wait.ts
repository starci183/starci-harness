/** The longest a told `Retry-After` is honoured (5 minutes): a server that says an hour is asked again after this. */
export const TOLD_WAIT_MAX_MS = 300_000

/** The longest pause the client takes by itself when the server named none: short, for a person who tries again by hand meets it too. */
export const OWN_PAUSE_MAX_MS = 8_000

/** The time before which the client does not ask one door again by itself. This tab alone remembers it. */
export interface DoorWait {
    /** What is left, in milliseconds, of the time the server named with `Retry-After`; 0 when none runs. */
    toldMs(): number
    /** Whether the door is left alone now, by a told time or by the client's own pause. */
    isHeld(): boolean
    /** Takes the status and the `Retry-After` of an answer; only a 429 or a 503 that names a readable time counts. */
    hear(status: number, retryAfter: string | null): void
    /** The door gave no usable answer and is given up for now: without a told time the own pause starts, twice the last one. */
    giveUp(): void
    /** Forgets the own pause, never a told time. */
    endPause(): void
    /** Forgets both: the door answered. */
    clear(): void
}

/** A stretch of the clock; `from` is kept so that a clock set back ends it instead of stretching it. */
interface Stretch {
    readonly from: number
    readonly until: number
}

/** The milliseconds a `Retry-After` names, as seconds or as an HTTP date; undefined when it is absent or unreadable. */
const waitOf = (retryAfter: string | null, now: number): number | undefined => {
    const text = retryAfter?.trim() ?? ""
    const ms = /^\d+$/u.test(text) ? Number(text) * 1000 : Date.parse(text) - now
    return Number.isNaN(ms) ? undefined : Math.min(ms, TOLD_WAIT_MAX_MS)
}

/** Creates the wait of one door; `baseMs` is the first own pause. */
export const createDoorWait = (now: () => number, baseMs: number): DoorWait => {
    let told: Stretch | undefined
    let own: Stretch | undefined
    let ownMs = 0
    const leftOf = (stretch: Stretch | undefined): number => {
        const at = now()
        return stretch === undefined || at < stretch.from ? 0 : Math.max(0, stretch.until - at)
    }
    const endPause = (): void => {
        own = undefined
        ownMs = 0
    }
    return {
        toldMs: () => leftOf(told),
        isHeld: () => leftOf(told) > 0 || leftOf(own) > 0,
        hear: (status, retryAfter) => {
            if (status !== 429 && status !== 503) return
            const from = now()
            const ms = waitOf(retryAfter, from)
            if (ms !== undefined) told = { from, until: from + ms }
        },
        giveUp: () => {
            if (leftOf(told) > 0) return
            ownMs = Math.min(ownMs === 0 ? baseMs : ownMs * 2, OWN_PAUSE_MAX_MS)
            const from = now()
            own = { from, until: from + ownMs }
        },
        endPause,
        clear: () => {
            told = undefined
            endPause()
        },
    }
}
