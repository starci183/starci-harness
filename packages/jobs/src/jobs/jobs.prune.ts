import { eachInOrder } from "@starci/common"
import { callFunction } from "../database.ts"
import type { JobsHost } from "../host.ts"
import { databaseRetention, DEFAULT_RETENTION } from "../retention.ts"
import type { JobRetentionPolicy } from "../retention.ts"
import type { JobsStore } from "../schema-version.ts"
import { JOBS_LOG_EVENTS } from "./jobs.log-events.ts"

/** The most jobs one statement deletes, and the most statements one run sends to a store: a run always ends, and the next one goes on. */
const BATCH = 2000
const MAX_BATCHES = 500

/** What one run deleted. */
export interface JobPruneCounts {
    /** The outbox rows. */
    readonly queueRows: number
    /** The jobs. */
    readonly jobRows: number
    /** The kept results of outside acts. */
    readonly effectRows: number
}

/** What `job_prune_by_kind` answers; a bigint arrives as text. */
interface PruneRow {
    readonly queue_rows: string
    readonly job_rows: string
    readonly effect_rows: string
}

/** Deletes the finished jobs whose time is over, with their outbox rows and the results of their acts, in short statements. A job that is not done is never touched. */
export class JobPruneService {
    readonly #stores: readonly JobsStore[]
    readonly #host: JobsHost
    readonly #policy: string

    constructor(stores: readonly JobsStore[], host: JobsHost, retention: JobRetentionPolicy = DEFAULT_RETENTION) {
        this.#stores = stores
        this.#host = host
        this.#policy = databaseRetention(retention)
    }

    /** Cleans every store, and answers what went. */
    async prune(): Promise<JobPruneCounts> {
        const now = this.#host.clock.now()
        const counts = { queueRows: 0, jobRows: 0, effectRows: 0 }
        await eachInOrder(this.#stores, async ({ manager, schema }) => {
            for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
                const [row] = await callFunction<PruneRow>(manager, schema, "job_prune_by_kind", [now, BATCH, this.#policy])
                counts.queueRows += Number(row?.queue_rows ?? 0)
                counts.effectRows += Number(row?.effect_rows ?? 0)
                counts.jobRows += Number(row?.job_rows ?? 0)
                if (Number(row?.job_rows ?? 0) < BATCH) return
            }
        })
        this.#host.logger.info(JOBS_LOG_EVENTS.Pruned, counts)
        return counts
    }
}
