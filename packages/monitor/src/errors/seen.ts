const FORGET_AFTER_MS = 60_000

/** How deep a chain of causes is followed. */
const DEPTH = 5

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null

/** The error and what caused it, from the outside in. */
export const chainOf = (cause: unknown): readonly object[] => {
    const chain: object[] = []
    let next: unknown = cause
    while (isObject(next) && chain.length < DEPTH && !chain.includes(next)) {
        chain.push(next)
        next = Reflect.get(next, "cause")
    }
    return chain
}

/** Remembers which errors were seen. */
export interface Seen {
    /** True when this error, or one that caused it, was marked within the last minute. */
    has(cause: unknown): boolean
    /** Marks the error and what caused it. */
    mark(cause: unknown): void
}

/**
 * One failure crosses many layers and is told of once. The memory holds a minute, not for ever: a rejected promise that is kept and awaited
 * again fails with the same object each time, and each time is a failure of its own.
 */
export const createSeen = (now: () => number): Seen => {
    const at = new WeakMap<object, number>()
    return {
        has: (cause) => chainOf(cause).some((error) => {
            const marked = at.get(error)
            return marked !== undefined && now() - marked < FORGET_AFTER_MS
        }),
        mark: (cause) => { for (const error of chainOf(cause)) at.set(error, now()) },
    }
}
