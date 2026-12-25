import { AsyncLocalStorage } from "node:async_hooks"
import type { EntityManager } from "typeorm"

/** The transaction that holds the fence of a job. */
interface Fence {
    readonly jobId: string
    readonly tx: EntityManager
}

/** `open` is false once the work of the transaction is over: a call the work did not wait for still runs in its scope. */
const scope = new AsyncLocalStorage<Fence & { open: boolean }>()

/** Runs `work` as the inside of the transaction that holds the row of the job. */
export const insideFence = <T>(fence: Fence, work: () => Promise<T>): Promise<T> => {
    const inside = { ...fence, open: true }
    return scope.run(inside, async () => {
        try {
            return await work()
        } finally {
            inside.open = false
        }
    })
}

/**
 * Where a guarded write of a job goes: into the fenced transaction it is called from, else to `manager`. On a connection of its own it would wait for the row that very transaction holds, and
 * the transaction for it, without end: Postgres sees no deadlock there, for one of the two waits in the process.
 */
export const managerInFence = (jobId: string, manager: EntityManager): EntityManager => {
    const fence = scope.getStore()
    return fence?.jobId === jobId && fence.open ? fence.tx : manager
}
