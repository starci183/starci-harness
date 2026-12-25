import { Injectable } from "@nestjs/common"
import type { EntityManager } from "typeorm"
import { InjectClock, type Clock } from "@modules/platform/clock"
import { callDbFunction } from "@modules/platform/database"
import { JobsError, JobsErrorCode } from "./errors/jobs.error"
import { InjectJobsLocation, InjectJobsManagers } from "./jobs.decorators"
import type { JobsLocation } from "./jobs.options"

/** One job a restore closed, as the person who looks its customer up needs it: ids only, never a text. */
export interface ClosedJob {
    /** The id of the outbox row. */
    readonly id: string
    /** The queue. */
    readonly queue: string
    /** When the job was written. */
    readonly createdAt: Date
    /** The ids its payload holds. */
    readonly belongs: object
}

/** Takes the closed jobs before they are committed as closed. */
export type ClosedJobsReport = (jobs: ReadonlyArray<ClosedJob>) => void

@Injectable()
/**
 * The step after a restore from a backup, while the app is still stopped (contexts/code/be/queues/job-end.yaml). The restored outbox says "handed over, not over yet" of jobs that may have run after the backup was made: handed out
 * again they could send a customer the same message twice, so they are closed instead, and answered, for a person to look at.
 */
export class JobClosureService {
    constructor(
        @InjectJobsManagers() private readonly managers: ReadonlyArray<EntityManager>,
        @InjectClock() private readonly clock: Clock,
        @InjectJobsLocation() private readonly location: JobsLocation,
    ) {}

    /** Closes every job that was handed over and is not over, oldest first; `report` runs before the commit, so a report that fails closes nothing. */
    async closeSent(report: ClosedJobsReport): Promise<number> {
        const [manager] = this.managers
        if (manager === undefined) throw new JobsError({ code: JobsErrorCode.ConnectionMissing })
        const closed = await manager.transaction(async (tx) => {
            const jobs = await callDbFunction<ClosedJob>(tx, `${this.location.schema}.queue_close_sent`, [this.clock.now()])
            report(jobs)
            return jobs
        })
        return closed.length
    }
}
