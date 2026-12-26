import { randomUUID } from "node:crypto"
import type { EntityManager } from "typeorm"
import { callFunction } from "../database.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import type { JobsHost } from "../host.ts"
import type { JobFrames, LiveRow } from "../live/live.frames.ts"
import type { QueueOutbox } from "../queue/index.ts"
import type { JobsStore } from "../schema-version.ts"
import type { JobRetryAnswer, JobRetryOutcome } from "./jobs.contracts.ts"
import type { JobDefinition } from "./jobs.definition.ts"
import type { JobRetries, JobRetryOptions } from "./jobs.port.ts"
import { writeResumeRequest } from "./jobs.resume.ts"

/** What `job_retry` answers. */
interface RetryRow extends LiveRow {
    readonly answer: JobRetryAnswer
    readonly id: string | null
    readonly by_relay: boolean
}

/** Which job: one by its id, or the one of a once key. */
interface RetryTarget {
    readonly id: string | null
    readonly queue: string | null
    readonly job: string | null
    readonly onceKey: string | null
    readonly personOnly: boolean | null
}

/** What a person may say of a lost act. A route passes on what it was sent, and any text but these two would make an act again that was made. */
const OUTCOMES: ReadonlySet<unknown> = new Set<JobRetryOutcome>(["made", "notMade"])

/** The door of a person to a stopped job. All it does is one call in the transaction of the caller. */
export class JobRetriesService implements JobRetries {
    readonly #store: Pick<JobsStore, "schema">
    readonly #outbox: QueueOutbox
    readonly #host: JobsHost
    readonly #frames: JobFrames

    constructor(store: Pick<JobsStore, "schema">, outbox: QueueOutbox, host: JobsHost, frames: JobFrames) {
        this.#store = store
        this.#outbox = outbox
        this.#host = host
        this.#frames = frames
    }

    retry<P extends object>(tx: EntityManager, definition: JobDefinition<P>, payload: P, options: JobRetryOptions): Promise<JobRetryAnswer> {
        const { queue, name: job, resume } = definition
        return this.#retry(tx, { id: null, queue, job, onceKey: definition.onceKey(payload), personOnly: resume === "person" }, options)
    }

    retryById(tx: EntityManager, jobId: string, options: JobRetryOptions): Promise<JobRetryAnswer> {
        return this.#retry(tx, { id: jobId, queue: null, job: null, onceKey: null, personOnly: null }, options)
    }

    async #retry(tx: EntityManager, { id, queue, job, onceKey, personOnly }: RetryTarget, { by, outcome }: JobRetryOptions): Promise<JobRetryAnswer> {
        if (outcome !== undefined && !OUTCOMES.has(outcome)) throw new JobsError({ code: JOBS_ERROR_CODES.RetryOutcomeInvalid })
        const [row] = await callFunction<RetryRow>(tx, this.#store.schema, "job_retry", [id, queue, job, onceKey, personOnly, by, outcome ?? null, this.#host.clock.now()])
        if (row === undefined) return "unknown-job"
        this.#frames.changed(tx, [row])
        // a tick has no row for the relay: a worker gives it to the broker, once this is committed
        if (row.answer === "started" && !row.by_relay && row.id !== null) await writeResumeRequest(this.#outbox, tx, { jobId: row.id, by }, `resume:${randomUUID()}`)
        return row.answer
    }
}
