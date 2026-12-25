import { Injectable } from "@nestjs/common"
import type { EntityManager } from "typeorm"
import { InjectClock, type Clock } from "@modules/platform/clock"
import { callDbFunction } from "@modules/platform/database"
import { databaseRetention } from "@modules/platform/queue"
import { JobsError, JobsErrorCode } from "./errors/jobs.error"
import { InjectJobsLocation, InjectJobsManagers } from "./jobs.decorators"
import type { JobsLocation } from "./jobs.options"

/** Maximum completed jobs deleted in one database batch. */
export const JOBS_PRUNE_BATCH = 2000

/** Upper bound on batches per invocation so a single run always terminates in bounded time. */
const MAX_PRUNE_BATCHES = 100

/** One row returned by `job_prune_by_kind` (bigint arrives as text). */
interface PruneBatchRecord {
    /** Deleted queue outbox rows. */
    readonly queue_rows: string | number
    /** Deleted completed job rows. */
    readonly job_rows: string | number
    /** Deleted effect rows. */
    readonly effect_rows: string | number
}

/** Totals deleted across every bounded batch of a prune run. */
export interface JobPruneResult {
    /** Deleted queue outbox rows. */
    readonly queueRows: number
    /** Deleted completed job rows. */
    readonly jobRows: number
    /** Deleted effect rows. */
    readonly effectRows: number
    /** Number of database batches executed. */
    readonly batches: number
}

@Injectable()
/** Prunes completed jobs and their ended outbox rows according to `databaseRetention` in bounded batches. */
export class JobPruneService {
    constructor(
        @InjectJobsManagers() private readonly managers: ReadonlyArray<EntityManager>,
        @InjectClock() private readonly clock: Clock,
        @InjectJobsLocation() private readonly location: JobsLocation,
    ) {}

    /** Runs `job_prune_by_kind` in bounded batches until a batch deletes fewer than `JOBS_PRUNE_BATCH` jobs or `maxBatches` is reached. */
    async prune(maxBatches: number = MAX_PRUNE_BATCHES): Promise<JobPruneResult> {
        const manager = this.writer()
        const now = this.clock.now()
        let queueRows = 0
        let jobRows = 0
        let effectRows = 0
        let batches = 0
        for (let pass = 0; pass < maxBatches; pass += 1) {
            const [row] = await callDbFunction<PruneBatchRecord>(manager, `${this.location.schema}.job_prune_by_kind`, [
                now,
                JOBS_PRUNE_BATCH,
                databaseRetention,
            ])
            batches += 1
            const removedQueue = Number(row?.queue_rows ?? 0)
            const removedJobs = Number(row?.job_rows ?? 0)
            const removedEffects = Number(row?.effect_rows ?? 0)
            queueRows += removedQueue
            jobRows += removedJobs
            effectRows += removedEffects
            if (removedJobs < JOBS_PRUNE_BATCH) break
        }
        return { queueRows, jobRows, effectRows, batches }
    }

    /** The entity manager of the connection that holds the jobs table. */
    private writer(): EntityManager {
        const [manager] = this.managers
        if (manager === undefined) throw new JobsError({ code: JobsErrorCode.ConnectionMissing })
        return manager
    }
}
