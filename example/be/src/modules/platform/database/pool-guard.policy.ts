/** The part of a node-postgres pool the guard wraps: `connect` in its callback form (TypeORM's) and its promise form. */
interface GuardedPool {
    connect: (...args: Array<unknown>) => unknown
}

/** Whether `candidate` is a pool with a `connect` function, the only part the guard needs. */
const isGuardedPool = (candidate: unknown): candidate is GuardedPool =>
    typeof candidate === "object" && candidate !== null && typeof Reflect.get(candidate, "connect") === "function"

/** Marks an error as transient for whoever classifies it by `failureClass` (a job runner, a retry), once; an error that already says its class keeps it. */
const markTransient = (error: unknown): unknown => {
    if (error instanceof Error && Reflect.get(error, "failureClass") === undefined) {
        Object.defineProperty(error, "failureClass", { value: "transient", configurable: true, enumerable: false })
    }
    return error
}

/** Awaits the promise form of `connect` and marks whatever it rejects with as transient before it goes on. */
const connectMarking = async (connect: () => unknown): Promise<unknown> => {
    try {
        return await connect()
    } catch (error) {
        markTransient(error)
        throw error
    }
}

/**
 * Makes a pool that cannot hand out a connection fail RETRYABLE: the wait for a free connection that ran out (`connectionTimeoutMillis`), a database that is down or
 * refuses connections, a connection that ended while it was being made. These are plain errors without a code, so nothing downstream could tell them from a defect;
 * the pool is the one place that knows they are the pool failing, and says so with the `failureClass` every consumer already reads.
 */
export const guardPool = (candidate: unknown): void => {
    if (!isGuardedPool(candidate)) return
    const pool = candidate
    const connect = pool.connect.bind(pool)
    pool.connect = (...args: Array<unknown>): unknown => {
        const callback = args[0]
        if (typeof callback === "function") {
            return connect((error: unknown, ...rest: Array<unknown>): unknown => {
                const result: unknown = Reflect.apply(callback, undefined, [
                    error === undefined || error === null ? error : markTransient(error),
                    ...rest,
                ])
                return result
            })
        }
        return connectMarking(() => connect(...args))
    }
}
