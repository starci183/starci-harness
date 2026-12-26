import type { EntityManager } from "typeorm"
import { callFunction } from "../database.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import type { JobsHost } from "../host.ts"
import { NO_FRAMES } from "../live/live.frames.ts"
import type { JobFrames, LiveRow } from "../live/live.frames.ts"
import type { JobsStore } from "../schema-version.ts"
import type { ClosedJob } from "./jobs.contracts.ts"
import type { ClosedJobItems } from "./jobs.port.ts"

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
    readonly #items: ClosedJobItems | undefined
    readonly #frames: JobFrames

    constructor(store: JobsStore, host: JobsHost, items?: ClosedJobItems, frames: JobFrames = NO_FRAMES) {
        this.#store = store
        this.#host = host
        this.#items = items
        this.#frames = frames
    }

    /** Closes every job that was handed over and is not over, and answers how many; `report` runs before the commit, so one that fails closes nothing. */
    closeSent(report: ClosedJobsReport): Promise<number> {
        return this.#store.manager.transaction(async (tx) => {
            const rows = await callFunction<ClosedJob & LiveRow>(tx, this.#store.schema, "queue_close_sent", [this.#host.clock.now()])
            this.#frames.changed(tx, rows)
            // the report holds the job and not where it stands
            const jobs = rows.map(({ id, queue, job, workspaceId, createdAt, dedupeKey, belongs }): ClosedJob => ({ id, queue, job, workspaceId, createdAt, dedupeKey, belongs }))
            await report(jobs, tx)
            return jobs.length
        })
    }

    /**
     * The same for a command: the app's `ClosedJobItems` tells its staff, and `closed-job <json>` is written for each, then `closed-jobs-done <count>` once they are closed. It refuses, and
     * closes nothing, while the app names no `closedJobs`: lines on a terminal are nobody's task.
     */
    async closeSentInto(output: LineOutput): Promise<void> {
        const items = this.#items
        if (items === undefined) {
            throw new JobsError({
                code: JOBS_ERROR_CODES.ClosedJobsUntold,
                cause: new Error("No job was closed. Name `closedJobs` at JobsModule.register of this process: the token of a provider that implements `ClosedJobItems` and writes something the staff of the app see for each closed job."),
            })
        }
        const count = await this.closeSent(async (jobs, tx) => {
            await items.write(jobs, tx)
            for (const job of jobs) output.write(`closed-job ${JSON.stringify(job)}\n`)
        })
        output.write(`closed-jobs-done ${String(count)}\n`)
    }
}
