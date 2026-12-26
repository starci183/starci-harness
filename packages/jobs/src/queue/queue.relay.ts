import type { BeforeApplicationShutdown, OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common"
import { eachInOrder } from "@starci/common"
import type { EntityManager } from "typeorm"
import { callFunction } from "../database.ts"
import { outboxDeliveryId } from "../delivery-id.ts"
import type { JobsHost } from "../host.ts"
import { isRefusedJob } from "./queue.errors.ts"
import { QUEUE_LOG_EVENTS } from "./queue.log-events.ts"
import type { QueueRuntimeOptions } from "./queue.options.ts"
import { FOLLOW_AFTER_MS, FOLLOW_EVERY_MS, WORKSPACE_ROOM } from "./queue.policy.ts"
import type { BrokerHolding, QueueTransport, TransportJob } from "./queue.transport.ts"
import type { QueueWorkers } from "./queue.workers.ts"

/** Jobs one look gave to Redis, until Redis says that they stand in its file. */
interface Unwritten {
    readonly jobs: readonly TransportJob[]
    readonly since: number
}

/** What the relay reads of the options. */
export type QueueRelayOptions = Pick<QueueRuntimeOptions, "schema" | "relay">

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

/** The job of a row; one that was resumed is due from now on. */
const jobOf = (row: OutboxRow, now: Date): TransportJob => {
    const { queue, job, payload, correlationId, workspaceId } = row
    return { queue, job, payload, correlationId, workspaceId, jobId: outboxDeliveryId(row), dueAt: row.resumeCount > 0 ? now.getTime() : Math.max(row.notBefore.getTime(), row.createdAt.getTime()) }
}

/**
 * Hands the rows of the outbox to the broker and follows each until its job ended.
 *
 * A look reads and locks the rows that wait, gives the broker each under its row id, and marks them sent in the same transaction: whatever breaks in between leaves them waiting, and a job added
 * twice is one job. Redis writes its file once a second. No look waits for that: beside the looks the relay asks whether the jobs were written, and hands over again at once what a Redis that
 * restarted meanwhile does not hold. A sent row is not over. It is open until its job is done or parked, which `QueueWorkers` writes, and the relay asks the broker again for every row open
 * longer than `FOLLOW_AFTER_MS`: the broker is a copy, and what it lost, gave up or holds as finished is handed over again.
 */
export class QueueRelay implements OnApplicationBootstrap, BeforeApplicationShutdown, OnApplicationShutdown {
    readonly #options: QueueRelayOptions
    readonly #manager: EntityManager
    readonly #transport: QueueTransport
    readonly #workers: Pick<QueueWorkers, "keepSchedulers">
    readonly #host: JobsHost
    readonly #unworked = new Set<string>()
    #nextFollowAt = 0
    #unwritten: Unwritten[] = []
    #confirming: Promise<void> | undefined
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
        await this.#confirming
    }

    async onApplicationShutdown(): Promise<void> {
        await this.#transport.close()
    }

    /** Asks Redis first: while it is away no transaction is opened that would hold its rows and its connection until the answer is late. */
    async #handOver(): Promise<number> {
        await this.#transport.answers()
        const handed = await this.#manager.transaction(async (tx) => {
            const now = this.#host.clock.now()
            const rows = await callFunction<OutboxRow>(tx, this.#options.schema, "queue_waiting", [this.#options.relay.batch, now, WORKSPACE_ROOM])
            if (rows.length === 0) return []
            const jobs = rows.map((row) => jobOf(row, now))
            const holdings = await Promise.all(jobs.map((job) => this.#ensure(job)))
            // a refused row counts as sent, or it would stand first in every look
            await callFunction(tx, this.#options.schema, "queue_mark_sent", [rows.map((row) => row.id), this.#host.clock.now()])
            return jobs.filter((_, index) => holdings[index] !== "refused")
        })
        this.#confirm(handed)
        return handed.length
    }

    /** One row that can never be handed over ends no look; a broker that fails does. */
    async #ensure(job: TransportJob): Promise<BrokerHolding | "refused"> {
        try {
            return await this.#transport.ensure(job)
        } catch (cause) {
            if (!isRefusedJob(cause)) throw cause
            this.#host.logger.error(QUEUE_LOG_EVENTS.RowRefused, cause, { queue: job.queue, jobId: job.jobId })
            return "refused"
        }
    }

    /** Notes what was handed over and asks for it beside the looks, one question at a time; what could not be asked for is taken along by the next look that reaches Redis. */
    #confirm(jobs: readonly TransportJob[]): void {
        const now = this.#host.clock.now().getTime()
        if (jobs.length > 0) this.#unwritten.push({ jobs, since: now })
        // the open rows are asked for by then
        this.#unwritten = this.#unwritten.filter(({ since }) => now - since < FOLLOW_AFTER_MS)
        if (this.#confirming !== undefined || this.#unwritten.length === 0) return
        this.#confirming = this.#confirmAll().finally(() => { this.#confirming = undefined })
    }

    async #confirmAll(): Promise<void> {
        while (this.#unwritten.length > 0) {
            const asked = this.#unwritten.splice(0)
            try {
                const lost = await this.#transport.persist(asked.flatMap(({ jobs }) => jobs))
                if (lost.length === 0) continue
                // not asked for a second time here: a Redis that loses these too is found by the open rows
                await Promise.all(lost.map((job) => this.#transport.ensure(job)))
                this.#host.logger.warn(QUEUE_LOG_EVENTS.HandedAgain, { count: lost.length })
            } catch (cause) {
                this.#unwritten.unshift(...asked)
                this.#host.logger.error(QUEUE_LOG_EVENTS.NotWritten, cause, { count: asked.reduce((sum, { jobs }) => sum + jobs.length, 0) })
                return
            }
        }
    }

    async #follow(): Promise<number> {
        const now = this.#host.clock.now()
        const pause = this.#nextFollowAt - now.getTime()
        // a pause longer than one is a clock that was set back
        if (pause > 0 && pause <= FOLLOW_EVERY_MS) return 0
        this.#nextFollowAt = now.getTime() + FOLLOW_EVERY_MS
        const { schema, relay } = this.#options
        const rows = await callFunction<OutboxRow>(this.#manager, schema, "queue_follow", [relay.batch, now, new Date(now.getTime() - FOLLOW_AFTER_MS)])
        // a whole batch: more may wait behind it
        if (rows.length >= relay.batch) this.#nextFollowAt = 0
        const added: TransportJob[] = []
        const queues = new Set<string>()
        await eachInOrder(rows, async (row) => {
            const job = jobOf(row, now)
            const holding = await this.#ensure(job)
            if (holding === "added") added.push(job)
            if (holding !== "refused") queues.add(row.queue)
        })
        if (added.length > 0) {
            this.#confirm(added)
            this.#host.logger.warn(QUEUE_LOG_EVENTS.HandedAgain, { count: added.length })
        }
        await eachInOrder([...queues], async (queue) => {
            const worked = await this.#transport.isWorked(queue)
            // told from the second time on: right after a start the workers of another process may not be there yet
            if (worked === false && this.#unworked.has(queue)) this.#host.logger.error(QUEUE_LOG_EVENTS.NoWorker, undefined, { queue })
            if (worked === false) this.#unworked.add(queue)
            else this.#unworked.delete(queue)
        })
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
            const cancel = this.#host.timer.schedule(resolve, this.#options.relay.intervalMs)
            this.#wake = () => {
                cancel()
                resolve()
            }
        })
    }
}
