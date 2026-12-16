import { BUS_ERROR_CODES, BusError } from "./errors.ts"
import { assertValidDedupeKey } from "./events.ts"
import type { BusStorePort } from "./types.ts"

/** Result of `InboxDeduplicator.runOnce`. */
export type InboxRunResult<TResult> =
    | { readonly executed: true; readonly result: TResult }
    | { readonly executed: false }

/** Wraps `BusStorePort.claimInbox` to guarantee idempotent consumer processing within a transaction. */
export class InboxDeduplicator {
    readonly #store: BusStorePort

    constructor(store: BusStorePort) {
        this.#store = store
    }

    /** Claims `(consumer, dedupeKey)` inside `tx`; returns `true` on first claim and `false` on duplicate delivery. */
    async claim(tx: unknown, consumer: string, dedupeKey: string): Promise<boolean> {
        if (consumer.trim().length === 0) {
            throw new BusError(BUS_ERROR_CODES.ConfigInvalid, { params: { field: "consumer" } })
        }
        const validDedupeKey = assertValidDedupeKey(dedupeKey)
        try {
            return await this.#store.claimInbox(tx, consumer, validDedupeKey)
        } catch (cause) {
            if (cause instanceof BusError) throw cause
            throw new BusError(BUS_ERROR_CODES.StoreFailed, { params: { operation: "claimInbox", consumer }, cause })
        }
    }

    /** Claims `(consumer, dedupeKey)` inside `tx` and runs `work` only if the claim succeeds. */
    async runOnce<TResult>(tx: unknown, consumer: string, dedupeKey: string, work: () => Promise<TResult>): Promise<InboxRunResult<TResult>> {
        const claimed = await this.claim(tx, consumer, dedupeKey)
        if (!claimed) {
            return { executed: false }
        }
        const result = await work()
        return { executed: true, result }
    }
}
