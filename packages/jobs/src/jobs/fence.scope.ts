import { AsyncLocalStorage } from "node:async_hooks"
import type { EntityManager } from "typeorm"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import type { GuardedWrite } from "./jobs.contracts.ts"

/** One fenced block that is running. */
interface Fence {
    readonly job: GuardedWrite
    readonly tx: EntityManager
    /** The block this one was called from, of this job or another. */
    readonly outer: Fence | undefined
    /** False once the work of the block is over: a call the work did not wait for still runs in its scope. */
    open: boolean
    /** The block that has joined this one and is not over; it never rejects. */
    joined: Promise<unknown> | undefined
}

const scope = new AsyncLocalStorage<Fence>()

const besideAnother = ({ jobId }: GuardedWrite): JobsError => new JobsError({ code: JOBS_ERROR_CODES.FenceParallel, params: { jobId } })

/**
 * The innermost open block of this job and token this call runs in, also when a block of another job stands between: its transaction holds the row, so on a connection of its own the call would
 * wait for it, and it for the call, without end. Postgres sees no deadlock there, for one of the two waits in the process.
 * While a block that joined it is open, whoever comes from outside of that one runs beside it: both would write into one savepoint, and a failure of one would undo what the other was told is written.
 */
const fenceOf = ({ jobId, expectedFencingToken }: GuardedWrite): Fence | undefined => {
    let fence = scope.getStore()
    while (fence !== undefined && !(fence.open && fence.job.jobId === jobId && fence.job.expectedFencingToken === expectedFencingToken)) fence = fence.outer
    if (fence?.joined !== undefined) throw besideAnother(fence.job)
    return fence
}

/** Where a guarded write of a job goes: into the fenced block it is called from, else to `manager`. */
export const managerInFence = (job: GuardedWrite, manager: EntityManager): EntityManager => fenceOf(job)?.tx ?? manager

/**
 * Runs `work` as the inside of a block, whose transaction holds the row of the job. A block the work did not wait for is waited for here, for a transaction that ends before its savepoint gives its
 * connection back to the pool still open, with the row held; then the whole is refused, for nobody would hear of the failure of that block.
 */
const insideFence = async <T>(job: GuardedWrite, tx: EntityManager, work: () => Promise<T>): Promise<T> => {
    const fence: Fence = { job, tx, outer: scope.getStore(), open: true, joined: undefined }
    try {
        const answer = await scope.run(fence, work)
        if (fence.joined !== undefined) throw besideAnother(job)
        return answer
    } finally {
        fence.open = false
        await fence.joined
    }
}

/**
 * Runs `work` in the fenced block of this job it is called from, as a savepoint, else in a transaction of `manager`. `hold` takes the row. Inside a block it asks before the savepoint: where a
 * statement of the outer work has failed the savepoint would fail too, and TypeORM would then end the outer transaction, so that what the outer work writes next stands outside of any.
 */
export const inFence = async <T>(job: GuardedWrite, manager: EntityManager, hold: (tx: EntityManager) => Promise<unknown>, work: (tx: EntityManager) => Promise<T>): Promise<T> => {
    const outer = fenceOf(job)
    if (outer === undefined) return manager.transaction(async (tx) => {
        await hold(tx)
        return insideFence(job, tx, () => work(tx))
    })
    const block = hold(outer.tx).then(() => outer.tx.transaction((tx) => insideFence(job, tx, () => work(tx))))
    outer.joined = block.catch(() => undefined)
    try {
        return await block
    } finally {
        outer.joined = undefined
    }
}
