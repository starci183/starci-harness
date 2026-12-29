import { readFailureOf, type ReadFailure } from "@starci/next-data"
import type { DataSlot } from "@/modules/types"

interface ListRead<T> {
    readonly data: ReadonlyArray<T> | undefined
    readonly error: unknown
    readonly isLoading: boolean
    readonly isValidating: boolean
}

/** A failed initial read stays distinct from an empty list. A later page failure leaves the earlier rows available. */
export const slotOfSwr = <T>(
    read: ListRead<T>,
    reason: ReadFailure = readFailureOf(read.error),
): DataSlot<ReadonlyArray<T>> => {
    if (reason === "forbidden") return { isForbidden: true }
    if (read.data === undefined) {
        if (read.isLoading) return { isLoading: true }
        if (read.error !== undefined) return { isError: true, reason }
        return { isLoading: true }
    }
    if (read.data.length === 0) return { isEmpty: true, isValidating: read.isValidating }
    return { items: read.data, isValidating: read.isValidating }
}

/** Keeps the status of a read when a connected block prepares its rows for display. */
export const mapSlot = <T, U>(slot: DataSlot<T>, map: (items: T) => U): DataSlot<U> =>
    "items" in slot ? { ...slot, items: map(slot.items) } : slot
