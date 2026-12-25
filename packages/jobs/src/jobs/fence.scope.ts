import { AsyncLocalStorage } from "node:async_hooks"
import type { EntityManager } from "typeorm"

/** The transaction that holds the fence of a job. */
interface OpenFence {
    readonly jobId: string
    readonly tx: EntityManager
}

const open = new AsyncLocalStorage<OpenFence>()

/** Runs `work` as the inside of the transaction that holds the row of the job. */
export const insideFence = <T>(fence: OpenFence, work: () => Promise<T>): Promise<T> => open.run(fence, work)

/**
 * Where a guarded write of a job goes: into the fenced transaction it is called from, else to `manager`. On a connection of its own it would wait for the row that very transaction holds, and
 * the transaction for it, without end: Postgres sees no deadlock there, for one of the two waits in the process.
 */
export const managerInFence = (jobId: string, manager: EntityManager): EntityManager => {
    const fence = open.getStore()
    return fence?.jobId === jobId ? fence.tx : manager
}
