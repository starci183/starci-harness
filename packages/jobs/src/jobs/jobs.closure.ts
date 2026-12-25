import { callFunction } from "../database.ts"
import type { JobsHost } from "../host.ts"
import type { JobsStore } from "../schema-version.ts"
import type { ClosedJob } from "./jobs.contracts.ts"

/** Takes the jobs that are about to be closed. */
export type ClosedJobsReport = (jobs: readonly ClosedJob[]) => void | Promise<void>

/**
 * The step after a restore from a backup, while the app is still stopped. The restored outbox says "handed over, not over yet" of jobs that may have run since the backup was made: handed out
 * again they could send a customer the same message twice, so they are closed and answered instead, for a person to look at.
 */
export class JobClosureService {
    readonly #store: JobsStore
    readonly #host: JobsHost

    constructor(store: JobsStore, host: JobsHost) {
        this.#store = store
        this.#host = host
    }

    /** Closes every job that was handed over and is not over, and answers how many; `report` runs before the commit, so one that fails closes nothing. */
    closeSent(report: ClosedJobsReport): Promise<number> {
        return this.#store.manager.transaction(async (tx) => {
            const jobs = await callFunction<ClosedJob>(tx, this.#store.schema, "queue_close_sent", [this.#host.clock.now()])
            await report(jobs)
            return jobs.length
        })
    }
}
