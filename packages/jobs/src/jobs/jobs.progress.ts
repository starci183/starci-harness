import { callFunction } from "../database.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import type { JobsHost } from "../host.ts"
import { NO_FRAMES } from "../live/live.frames.ts"
import type { JobFrames, LiveRow } from "../live/live.frames.ts"
import type { JobsStore } from "../schema-version.ts"
import { managerInFence } from "./fence.scope.ts"
import type { ClaimedJob } from "./jobs.contracts.ts"
import type { JobProgress } from "./jobs.port.ts"

/** Keeps the progress of a job on its row, under the token of its claim: whoever looks later reads where it stands. */
export class JobProgressService implements JobProgress {
    readonly #store: JobsStore
    readonly #host: JobsHost
    readonly #frames: JobFrames

    constructor(store: JobsStore, host: JobsHost, frames: JobFrames = NO_FRAMES) {
        this.#store = store
        this.#host = host
        this.#frames = frames
    }

    async report(job: ClaimedJob, done: number, total: number, labelKey: string): Promise<void> {
        const { jobId, fencingToken: token } = job
        const manager = managerInFence({ jobId, expectedFencingToken: token }, this.#store.manager)
        const rows = await callFunction<LiveRow>(manager, this.#store.schema, "job_progress", [jobId, token, JSON.stringify({ done, total, labelKey }), this.#host.clock.now()])
        if (rows.length === 0) throw new JobsError({ code: JOBS_ERROR_CODES.FencedOut, params: { jobId, token } })
        this.#frames.changed(manager, rows)
    }
}
