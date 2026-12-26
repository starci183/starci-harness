import type { EntityManager } from "typeorm"
import { callFunction } from "../database.ts"
import type { JobsHost } from "../host.ts"
import { declarationOf } from "../live/live.declarations.ts"
import { NO_FRAMES } from "../live/live.frames.ts"
import type { JobFrames, LiveRow } from "../live/live.frames.ts"
import { topicOf } from "../live/live.topic.ts"
import { QUEUE_ERROR_CODES, QueueError } from "./queue.errors.ts"
import type { QueueStoreOptions } from "./queue.options.ts"
import { isCorrelationId, isQueueName } from "./queue.policy.ts"
import type { QueueOutbox, QueueWriteOptions } from "./queue.port.ts"

/** The writing side: a job is a row of the caller's transaction, and the relay hands it over after the commit. */
export class QueueOutboxWriter implements QueueOutbox {
    readonly #schema: string
    readonly #host: JobsHost
    readonly #frames: JobFrames

    constructor(options: Pick<QueueStoreOptions, "schema">, host: JobsHost, frames: JobFrames = NO_FRAMES) {
        this.#schema = options.schema
        this.#host = host
        this.#frames = frames
    }

    async write(tx: EntityManager, queue: string, payload: object, options: QueueWriteOptions): Promise<boolean> {
        const { correlationId, job = queue, dedupeKey, notBefore, serialKey, workspaceId } = options
        if (!isQueueName(queue)) throw new QueueError({ code: QUEUE_ERROR_CODES.NameInvalid, params: { queue } })
        if (!isCorrelationId(correlationId)) throw new QueueError({ code: QUEUE_ERROR_CODES.CorrelationInvalid })
        if (job === "" || dedupeKey?.includes(":") === false) throw new QueueError({ code: QUEUE_ERROR_CODES.DedupeKeyInvalid, params: { queue, job } })
        const now = this.#host.clock.now()
        const declared = declarationOf(queue, job)
        const topic = declared === undefined ? null : topicOf(declared, payload, this.#host.logger)
        const rows = await callFunction<LiveRow & { readonly inserted: boolean }>(tx, this.#schema, "queue_write", [
            queue,
            job,
            JSON.stringify(payload),
            now,
            correlationId,
            dedupeKey ?? null,
            notBefore ?? now,
            serialKey ?? null,
            workspaceId ?? null,
            topic?.principalId ?? null,
            topic?.root ?? null,
        ])
        this.#frames.changed(tx, rows)
        return rows[0]?.inserted === true
    }
}
