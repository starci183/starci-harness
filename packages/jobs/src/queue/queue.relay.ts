import type { BeforeApplicationShutdown, OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common"
import { eachInOrder } from "@starci/common"
import type { EntityManager } from "typeorm"
import { callFunction } from "../database.ts"
import { outboxDeliveryId } from "../delivery-id.ts"
import type { JobsHost } from "../host.ts"
import { QUEUE_LOG_EVENTS } from "./queue.log-events.ts"
import type { QueueRuntimeOptions } from "./queue.options.ts"
import { FOLLOW_AFTER_MS, FOLLOW_EVERY_MS } from "./queue.policy.ts"
import type { BrokerHolding, QueueTransport, TransportJob } from "./queue.transport.ts"
import type { QueueWorkers } from "./queue.workers.ts"

/** What the relay reads of the options. */
export type QueueRelayOptions = Pick<QueueRuntimeOptions, "schema" | "relayBatch" | "relayIntervalMs">

/** One row `queue_waiting` or `queue_follow` answers. */
interface OutboxRow {
    readonly id: string
    readonly queue: string
    readonly job: string
    readonly payload: object
    readonly correlationId: string
    readonly workspaceId: string | null
    readonly notBefore: Date
    readonly createdAt: Date
    readonly resumeCount: number
}

const jobOf = (row: OutboxRow): TransportJob => {
    const { queue, job, payload, correlationId, workspaceId } = row
    return { queue, job, payload, correlationId, workspaceId, jobId: outboxDeliveryId(row), dueAt: Math.max(row.notBefore.getTime(), row.createdAt.getTime()) }
}

/**
 * Hands the rows of the outbox to the broker and follows each until its job ended.
 *
 * A look reads and locks the rows that wait, adds each under its row id, waits until Redis has written them down, and marks them sent in the same transaction: whatever breaks in between
 * leaves them waiting, and a job added twice is one job. A sent row is not over. It is open until its job is done or parked, which `QueueWorkers` writes, and the relay asks the broker again
 * for every row open longer than `FOLLOW_AFTER_MS`: the broker is a copy, and what it lost or gave up is handed over again.
 */
export class QueueRelay implements OnApplicationBootstrap, BeforeApplicationShutdown, OnApplicationShutdown {
    readonly #options: QueueRelayOptions
    readonly #manager: EntityManager
    readonly #transport: QueueTransport
    readonly #workers: Pick<QueueWorkers, "keepSchedulers">
    readonly #host: JobsHost
    #nextFollowAt = 0
    #running = false
    #loop: Promise<void> = Promise.resolve()
    #wake = (): void => undefined

    constructor(options: QueueRelayOptions, manager: EntityManager, transport: QueueTransport, workers: Pick<QueueWorkers, "keepSchedulers">, host: JobsHost) {
        this.#options = options
        this.#manager = manager
        this.#transport = transport
        this.#workers = workers
        this.#host = host
    }

    /** One look: the rows that wait, then the open ones whose time has come. Answers how many it took. */
    async relay(): Promise<number> {
        return (await this.#handOver()) + (await this.#follow())
    }

    onApplicationBootstrap(): void {
        this.#running = true
        this.#loop = this.#run()
    }

    /** Ends the loop while the database is still there; what is written from now on waits for another process. */
    async beforeApplicationShutdown(): Promise<void> {
        this.#running = false
        this.#wake()
        await this.#loop
    }

    async onApplicationShutdown(): Promise<void> {
        await this.#transport.close()
    }

    #handOver(): Promise<number> {
        return this.#manager.transaction(async (tx) => {
            const rows = await callFunction<OutboxRow>(tx, this.#options.schema, "queue_waiting", [this.#options.relayBatch, this.#host.clock.now()])
            if (rows.length === 0) return 0
            const jobs = rows.map(jobOf)
            await eachInOrder(jobs, (job) => this.#transport.add(job))
            await this.#transport.persist(jobs)
            await callFunction(tx, this.#options.schema, "queue_mark_sent", [rows.map((row) => row.id), this.#host.clock.now()])
            return rows.length
        })
    }

    async #follow(): Promise<number> {
        const now = this.#host.clock.now()
        if (now.getTime() < this.#nextFollowAt) return 0
        this.#nextFollowAt = now.getTime() + FOLLOW_EVERY_MS
        const { schema, relayBatch } = this.#options
        const rows = await callFunction<OutboxRow>(this.#manager, schema, "queue_follow", [relayBatch, now, new Date(now.getTime() - FOLLOW_AFTER_MS)])
        // a whole batch: more may wait behind it
        if (rows.length >= relayBatch) this.#nextFollowAt = 0
        const added: TransportJob[] = []
        await eachInOrder(rows, async (row) => {
            const job = jobOf(row)
            const holding: BrokerHolding = await this.#transport.ensure(job)
            if (holding === "added") added.push(job)
            if (holding !== "finished") return
            await callFunction(this.#manager, schema, "queue_end", [row.id, row.resumeCount, now])
            this.#host.logger.warn(QUEUE_LOG_EVENTS.EndRecovered, { queue: row.queue, jobId: job.jobId })
        })
        if (added.length > 0) {
            await this.#transport.persist(added)
            this.#host.logger.warn(QUEUE_LOG_EVENTS.HandedAgain, { count: added.length })
        }
        await this.#workers.keepSchedulers()
        return rows.length
    }

    async #run(): Promise<void> {
        while (this.#isRunning()) {
            const taken = await this.relay().catch((cause: unknown) => {
                this.#host.logger.error(QUEUE_LOG_EVENTS.RelayFailed, cause)
                return 0
            })
            if (taken === 0 && this.#isRunning()) await this.#pause()
        }
    }

    #isRunning(): boolean {
        return this.#running
    }

    #pause(): Promise<void> {
        return new Promise((resolve) => {
            const cancel = this.#host.timer.schedule(resolve, this.#options.relayIntervalMs)
            this.#wake = () => {
                cancel()
                resolve()
            }
        })
    }
}
