// Which frames live and which draws next. Every frame runs a whole app on the book's own thread, so few exist, fewer draw at once, the one nearest the middle of
// the window first, and none starts while the reader scrolls.

interface Waiting {
    readonly distance: () => number
    readonly start: () => void
}

export interface FrameQueue {
    /** Asks for a turn; the answer gives the turn back, or takes the ask back when it has not started. */
    readonly ask: (one: Waiting) => () => void
    /** Starts nothing for this long, then goes on; 0 looks again at once. */
    readonly hold: (milliseconds: number) => void
    readonly drawing: () => number
}

export function frameQueue(atOnce: () => number): FrameQueue {
    const waiting: Waiting[] = []
    const busy = new Set<Waiting>()
    let isAsked = false
    let held: ReturnType<typeof setTimeout> | null = null
    const pump = (): void => {
        isAsked = false
        if (held !== null) return
        waiting.sort((one, other) => one.distance() - other.distance())
        while (busy.size < atOnce()) {
            const next = waiting.shift()
            if (next === undefined) return
            busy.add(next)
            next.start()
        }
    }
    // the frames of one paint ask together, so the nearest of them goes first
    const later = (): void => {
        if (isAsked) return
        isAsked = true
        queueMicrotask(pump)
    }
    return {
        ask(one) {
            waiting.push(one)
            later()
            return () => {
                const at = waiting.indexOf(one)
                if (at >= 0) waiting.splice(at, 1)
                if (busy.delete(one) || at >= 0) later()
            }
        },
        hold(milliseconds) {
            if (held !== null) clearTimeout(held)
            held = null
            if (milliseconds > 0) {
                held = setTimeout(() => {
                    held = null
                    pump()
                }, milliseconds)
            } else later()
        },
        drawing: () => busy.size,
    }
}

/** How far a place is from the middle of a window of this height: 0 when it lies across it. */
export const fromMiddle = (place: { readonly top: number; readonly bottom: number }, height: number): number => (place.top <= height / 2 && place.bottom >= height / 2 ? 0 : Math.min(Math.abs(place.top - height / 2), Math.abs(place.bottom - height / 2)))

export interface Placed {
    /** Where the place stands in the window; null when it is not shown. */
    readonly place: () => { readonly top: number; readonly bottom: number } | null
    readonly set: (isLive: boolean) => void
}

export interface LiveSet {
    readonly join: (one: Placed) => () => void
    readonly refresh: () => void
}

/** The places that hold a frame: at most `cap`, the nearest to the middle. One comes in within half a screen and may stay up to two screens away. */
export function liveSet(cap: () => number, height: () => number): LiveSet {
    const places = new Set<Placed>()
    const live = new Set<Placed>()
    let isAsked = false
    const refresh = (): void => {
        isAsked = false
        const window = height()
        const wanted = [...places]
            .flatMap((one) => {
                const place = one.place()
                if (place === null) return []
                const reach = (live.has(one) ? 2 : 0.5) * window
                return place.bottom > -reach && place.top < window + reach ? [{ one, far: fromMiddle(place, window) }] : []
            })
            .sort((first, second) => first.far - second.far)
            .slice(0, cap())
        const next = new Set(wanted.map((entry) => entry.one))
        for (const one of places) {
            if (next.has(one) === live.has(one)) continue
            if (next.has(one)) live.add(one)
            else live.delete(one)
            one.set(next.has(one))
        }
    }
    return {
        join(one) {
            places.add(one)
            if (!isAsked) {
                isAsked = true
                queueMicrotask(refresh)
            }
            return () => {
                places.delete(one)
                live.delete(one)
            }
        },
        refresh,
    }
}
