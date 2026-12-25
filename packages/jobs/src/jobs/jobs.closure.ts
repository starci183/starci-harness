import type { EntityManager } from "typeorm"
import { callFunction } from "../database.ts"
import type { JobsHost } from "../host.ts"
import type { JobsStore } from "../schema-version.ts"
import type { ClosedJob } from "./jobs.contracts.ts"

/** Takes the jobs that are about to be closed, and turns each into something staff see. What it writes with `tx` is one commit with the closing. */
export type ClosedJobsReport = (jobs: readonly ClosedJob[], tx: EntityManager) => void | Promise<void>

/** Where the lines of a report go, such as `process.stdout`. */
export interface LineOutput {
    /** Writes one line, its end included. */
    write(line: string): unknown
}

/**
 * The step after a restore from a backup, while the app is still stopped. The restored outbox says "handed over, not over yet" of jobs that may have run since the backup was made: handed out
 * again they could send a customer the same message twice, so they are closed and answered instead. What a closed job stood for happens no more by itself: the app has to tell its staff of each.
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
            await report(jobs, tx)
            return jobs.length
        })
    }

    /** Closes them the same way and writes `closed-job <json>` for each, then `closed-jobs-done <count>` once they are closed. */
    async closeSentInto(output: LineOutput): Promise<void> {
        const count = await this.closeSent((jobs) => { for (const job of jobs) output.write(`closed-job ${JSON.stringify(job)}\n`) })
        output.write(`closed-jobs-done ${String(count)}\n`)
    }
}
