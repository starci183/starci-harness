import { Injectable } from "@nestjs/common"
import type { EntityManager } from "typeorm"
import { InjectQueueOutbox, type QueueOutbox } from "@modules/platform/jobs"
import type { @@Queue@@Payload } from "./@@queue@@.contracts"
import { @@queueUpper@@_JOB } from "./@@queue@@.jobs"

@Injectable()
/** The typed producer of the @@queue@@ queue. */
export class @@Queue@@Queue {
    constructor(@InjectQueueOutbox() private readonly outbox: QueueOutbox) {}

    /** Enqueues one @@queue@@ job in the transaction of the caller: the job exists exactly when the change that needs it commits. False when it was there already. */
    enqueue@@Queue@@(payload: @@Queue@@Payload, tx: EntityManager, correlationId: string): Promise<boolean> {
        return this.outbox.write(tx, @@queueUpper@@_JOB.queue, payload, {
            correlationId,
            job: @@queueUpper@@_JOB.name,
            dedupeKey: @@queueUpper@@_JOB.onceKey(payload),
        })
    }
}
