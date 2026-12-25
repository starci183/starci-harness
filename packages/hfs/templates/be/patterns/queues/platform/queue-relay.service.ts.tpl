import { Injectable } from "@nestjs/common"
import type { EntityManager } from "typeorm"
import { InjectClock, type Clock } from "@modules/platform/clock"
import { InjectLogger, type Logger } from "@modules/platform/logging"
import { eachInOrder } from "@modules/platform/primitives"
import { OutboxRelayPolicy } from "@modules/platform/outbox"
import { InjectQueueOptions, InjectQueueRelayManagers, InjectQueueTransport } from "./queue.decorators"
import { QueueLogEvent } from "./queue.log-events"
import type { QueueOptions } from "./queue.options"
import { FOLLOW_AFTER_MS, FOLLOW_EVERY_MS, outboxDeliveryId } from "./queue.policy"
import { QueueWorkerService } from "./queue-worker.service"
import type { BrokerHolding, QueueTransport } from "./queue-transport.port"
import { callDbFunction } from "@modules/platform/database"

/** One waiting row queue_waiting returns. */
interface QueueRow {
    /** The correlation id recorded by the producer's transaction. */
    readonly correlationId: string
    /** The row id: it is the BullMQ job id, so a repeated relay pass adds nothing. */
    readonly id: string
    /** The queue the job goes to. */
    readonly queue: string
    /** The payload, as the database returns the jsonb value. */
    readonly payload: object
}

/** One open row queue_follow returns: handed over before, and its job not known to be over. */
interface OpenQueueRow extends QueueRow {
    /** The resume that opened the row again; 0 = none. */
    readonly resumeCount: number
}

@Injectable()
/**
 * The relay of the queue outbox: it adds each waiting row to BullMQ with the row id as the job id, waits until Redis has written
 * those jobs to its append-only file, and only then marks the rows sent in the same transaction (the loop is `OutboxRelayPolicy`'s).
 * A job Redis loses before that write leaves its row waiting, so the next pass adds it again; a crash between the add and the mark
 * does the same, which BullMQ ignores while it holds the id and the job fence absorbs afterwards.
 *
 * A row is not over when it is sent (contexts/code/be/queues/job-end.yaml). It stays open until its job ended, which `QueueWorkerService` writes, and the relay asks the broker again for every
 * row open for longer than `FOLLOW_AFTER_MS`: the broker is a copy, and what it lost is handed over again. New rows go first; the open ones follow, one batch at a time.
 */
export class QueueRelayService extends OutboxRelayPolicy<QueueRow> {
    protected readonly outbox = "queue"
    private nextFollowAt = 0

    constructor(
        @InjectQueueOptions() private readonly options: QueueOptions,
        @InjectQueueRelayManagers() protected readonly managers: ReadonlyArray<EntityManager>,
        @InjectQueueTransport() private readonly transport: QueueTransport,
        @InjectClock() private readonly clock: Clock,
        @InjectLogger() protected readonly logger: Logger,
        private readonly workers: QueueWorkerService,
    ) {
        super()
    }

    /** One pass: the waiting rows of each connection, then the open ones the broker may have lost. */
    override async relay(): Promise<number> {
        const relayed = await super.relay()
        return relayed + (await this.follow())
    }

    /** Asks the broker again for one batch of open rows per connection, and for the schedulers of this process, which are written nowhere but in the broker; answers how many rows it took. */
    private async follow(): Promise<number> {
        const now = this.clock.now()
        if (now.getTime() < this.nextFollowAt) return 0
        this.nextFollowAt = now.getTime() + FOLLOW_EVERY_MS
        let taken = 0
        await eachInOrder(this.managers, async (manager) => {
            const rows = await callDbFunction<OpenQueueRow>(manager, `${this.options.schema}.queue_follow`, [this.options.relayBatch, now, new Date(now.getTime() - FOLLOW_AFTER_MS)])
            // a whole batch: more may wait behind it, so the next pass goes on
            if (rows.length >= this.options.relayBatch) this.nextFollowAt = 0
            taken += rows.length
            await this.ensure(manager, rows, now)
        })
        await this.workers.keepSchedulers()
        return taken
    }

    private async ensure(manager: EntityManager, rows: ReadonlyArray<OpenQueueRow>, now: Date): Promise<void> {
        const holding = new Map<string, BrokerHolding>()
        await eachInOrder(rows, async (row) => {
            holding.set(row.id, await this.transport.ensure(row.queue, outboxDeliveryId(row), row.payload, row.correlationId))
        })
        const added = rows.filter((row) => holding.get(row.id) === "added")
        if (added.length > 0) {
            await this.transport.persist(added.map((row) => ({ queue: row.queue, jobId: outboxDeliveryId(row) })))
            this.logger.warn(QueueLogEvent.HandedAgain, { count: added.length })
        }
        await eachInOrder(rows.filter((row) => holding.get(row.id) === "finished"), async (row) => {
            await callDbFunction(manager, `${this.options.schema}.queue_end`, [row.id, row.resumeCount, now])
            this.logger.warn(QueueLogEvent.EndRecovered, { queue: row.queue, jobId: row.id })
        })
    }

    protected async select(tx: EntityManager): Promise<Array<QueueRow>> {
        return [...(await callDbFunction<QueueRow>(tx, `${this.options.schema}.queue_waiting`, [this.options.relayBatch]))]
    }

    protected async deliver(rows: ReadonlyArray<QueueRow>): Promise<void> {
        await eachInOrder(rows, (row) => this.transport.add(row.queue, row.id, row.payload, row.correlationId))
        await this.transport.persist(rows.map((row) => ({ queue: row.queue, jobId: row.id })))
    }

    protected async mark(tx: EntityManager, rows: ReadonlyArray<QueueRow>): Promise<void> {
        await callDbFunction(tx, `${this.options.schema}.queue_mark_sent`, [rows.map((row) => row.id), this.clock.now()])
    }

    protected idle(): Promise<void> {
        return this.transport.wait(this.options.relayIntervalMs)
    }
}
