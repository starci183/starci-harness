import { AiRouterError } from "./errors.ts"
import type { LivePool, LiveRouter, MaybePromise } from "./types.ts"

/** Where the changing part of a live pool comes from: the environment, a store of the app, or both. */
export interface PoolSource<Profiles extends string = string> {
    /** The whole pool as it is now: every provider with its keys, plus the defaults and profiles. */
    read(): MaybePromise<LivePool<Profiles>>
    /** Calls `changed` whenever `read` would answer something else; returns what ends the subscription. */
    subscribe(changed: () => void): () => void
}

/** A router that follows a source. */
export interface FollowedPool {
    /** Settles when the first read is applied, or has failed. */
    readonly ready: Promise<void>
    /** Ends the subscription; a read still in flight then changes nothing. */
    stop(): void
}

/** What a failed read is told as. The source's own error is not carried: it may quote what it read, a key value too. */
function readFailure(message: string): AiRouterError {
    return new AiRouterError({ errorClass: "config", message: `${message}; the pool stays as it was` })
}

/**
 * Keeps a live router's pool equal to what `source` answers. It subscribes before the first read, never reads twice at
 * once, and after changes that came in during a read reads exactly once more, so the last state wins. A read that
 * fails leaves the pool as it is; an invalid pool is refused as `replace` refuses it, which still takes out the keys it
 * does not name. Both call `onError` with an `AiRouterError` of class `config`, whose message says what became of the
 * pool. With `onError` that holds for the first read too: `ready` resolves, the router keeps what it was made
 * with, and the next change reads again. Without `onError` a failed first read rejects `ready` with its own error and
 * ends the subscription.
 */
export function followPool<Profiles extends string = string>(router: LiveRouter<Profiles>, source: PoolSource<Profiles>, onError?: (error: unknown) => void): FollowedPool {
    let changed = false
    let reading = true
    let stopped = false
    let unsubscribe: (() => void) | undefined

    function stop(): void {
        stopped = true
        const end = unsubscribe
        unsubscribe = undefined
        end?.()
    }

    function report(error: unknown): void {
        // The observer's failure is the observer's, thrown or rejected.
        void new Promise<void>((resolve) => {
            resolve(onError?.(error))
        }).catch(() => undefined)
    }

    /** One read, applied unless stopped meanwhile; it throws what may be told further. */
    async function apply(): Promise<void> {
        changed = false
        let pool: LivePool<Profiles>
        try {
            pool = await source.read()
        } catch (error) {
            if (stopped) return
            throw onError === undefined ? error : readFailure("the pool source could not be read")
        }
        if (stopped) return
        try {
            router.replace(pool)
        } catch (error) {
            // A refusal of the router names ids and aliases only; anything else comes from the shape of the source's answer.
            throw onError === undefined || error instanceof AiRouterError ? error : readFailure("the pool source gave a pool that cannot be read")
        }
    }

    async function drain(): Promise<void> {
        reading = true
        while (changed && !stopped) await apply().catch(report)
        reading = false
    }

    async function first(): Promise<void> {
        unsubscribe = source.subscribe(() => {
            changed = true
            if (!reading && !stopped) void drain()
        })
        try {
            await apply()
        } catch (error) {
            if (onError === undefined) {
                stop()
                throw error
            }
            report(error)
        }
        void drain()
    }

    const ready = first()
    // A caller who never awaits `ready` gets no unhandled rejection; one who does still gets the error.
    ready.catch(() => undefined)
    return { ready, stop }
}
