import type { EntityManager } from "typeorm"
import { callFunction } from "../database.ts"
import type { JobsHost } from "../host.ts"
import { QUEUE_ERROR_CODES, QueueError } from "./queue.errors.ts"
import type { QueueStoreOptions } from "./queue.options.ts"
import { isCorrelationId, isQueueName } from "./queue.policy.ts"
import type { QueueOutbox, QueueWriteOptions } from "./queue.port.ts"

/** The writing side: a job is a row of the caller's transaction, and the relay hands it over after the commit. */
export class QueueOutboxWriter implements QueueOutbox {
    readonly #schema: string
    readonly #host: JobsHost

    constructor(options: Pick<QueueStoreOptions, "schema">, host: JobsHost) {
        this.#schema = options.schema
        this.#host = host
    }

    async write(tx: EntityManager, queue: string, payload: object, options: QueueWriteOptions): Promise<boolean> {
        const { correlationId, job = queue, dedupeKey, notBefore, serialKey, workspaceId } = options
        if (!isQueueName(queue)) throw new QueueError({ code: QUEUE_ERROR_CODES.NameInvalid, params: { queue } })
        if (!isCorrelationId(correlationId)) throw new QueueError({ code: QUEUE_ERROR_CODES.CorrelationInvalid })
        if (job === "" || dedupeKey?.includes(":") === false) throw new QueueError({ code: QUEUE_ERROR_CODES.DedupeKeyInvalid, params: { queue, job } })
        const now = this.#host.clock.now()
        const rows = await callFunction<{ readonly inserted: boolean }>(tx, this.#schema, "queue_write", [
            queue,
            job,
            JSON.stringify(payload),
            now,
            correlationId,
            dedupeKey ?? null,
            notBefore ?? now,
            serialKey ?? null,
            workspaceId ?? null,
        ])
        return rows[0]?.inserted === true
    }
}
