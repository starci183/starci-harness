import type { BeforeApplicationShutdown, OnApplicationBootstrap } from "@nestjs/common"
import { eachInOrder } from "@starci/common"
import type { EntityManager } from "typeorm"
import { callFunction } from "../database.ts"
import { outboxDeliveryOf, tickOf } from "../delivery-id.ts"
import type { DeliveryTick } from "../delivery-id.ts"
import type { JobsHost } from "../host.ts"
import type { QueueDelivery, QueueHandler, QueueHandling, QueueSchedulerDefinition } from "./queue.contracts.ts"
import { QUEUE_ERROR_CODES, QueueError } from "./queue.errors.ts"
import { QUEUE_LOG_EVENTS } from "./queue.log-events.ts"
import type { QueueRuntimeOptions } from "./queue.options.ts"
import { FOREIGN_TICK_MS, FOREIGN_TICK_WAIT_MS, PARKED_JOBS_SWEEP_QUEUE } from "./queue.policy.ts"
import type { QueueRedelivery, QueueWorkerRegistry, RedeliveredJob } from "./queue.port.ts"
import { QueueStateReader } from "./queue.state.ts"
import type { QueueTransport } from "./queue.transport.ts"

/** What the workers read of the options. */
export type QueueWorkersOptions = Pick<QueueRuntimeOptions, "schema" | "queues">

/** The consuming side: the handlers and schedules the app registers, one worker a queue once it has started, and the end of a job on its outbox row. */
export class QueueWorkers implements QueueWorkerRegistry, QueueRedelivery, OnApplicationBootstrap, BeforeApplicationShutdown {
    readonly #options: QueueWorkersOptions
    readonly #manager: EntityManager
    readonly #transport: QueueTransport
    readonly #host: JobsHost
    readonly #handlers = new Map<string, QueueHandler>()
    readonly #schedulers: QueueSchedulerDefinition[]
    /** When this process first saw a tick of a schedule it does not have, by the id of the tick. */
    readonly #foreignSince = new Map<string, number>()
    #started = false

    constructor(options: QueueWorkersOptions, manager: EntityManager, transport: QueueTransport, host: JobsHost) {
        this.#options = options
        this.#manager = manager
        this.#transport = transport
        this.#host = host
        this.#schedulers = [...(options.queues.schedulers ?? [])]
    }

    add(handler: QueueHandler): void {
        const { queue } = handler
        this.#handlers.set(queue, {
            queue,
            handle: (delivery) => this.#host.correlation.run(delivery.correlationId, () => this.#settle(handler, delivery)),
            letGo: async () => { await handler.letGo?.() },
        })
    }

    addScheduler(scheduler: QueueSchedulerDefinition): void {
        this.#schedulers.push(scheduler)
    }

    worked(): readonly string[] {
        return [...this.#handlers.keys()].filter((queue) => this.#works(queue))
    }

    async redeliver(job: RedeliveredJob): Promise<void> {
        const { deliveryId: jobId, ...rest } = job
        await this.#transport.ensure({ ...rest, jobId, dueAt: this.#host.clock.now().getTime() })
        const lost = await this.#transport.persist([{ queue: job.queue, jobId }])
        if (lost.length > 0) throw new QueueError({ code: QUEUE_ERROR_CODES.JobLost, params: { queue: job.queue, jobId } })
    }

    /** Registers again each schedule the broker no longer holds: it is written nowhere else, so a broker that lost its data would fire no tick until the next start. */
    async keepSchedulers(): Promise<void> {
        if (!this.#started) return
        await eachInOrder(this.#ownSchedulers(), async (scheduler) => {
            if (await this.#transport.holdsScheduler(scheduler)) return
            if (await this.#register(scheduler)) this.#host.logger.warn(QUEUE_LOG_EVENTS.SchedulerRestored, { scheduler: scheduler.id })
        })
    }

    async onApplicationBootstrap(): Promise<void> {
        const { concurrency, concurrencyByQueue } = this.#options.queues
        const handlers = [...this.#handlers.values()].filter(({ queue }) => this.#works(queue))
        await eachInOrder(handlers, (handler) => this.#transport.work(handler, concurrencyByQueue?.[handler.queue] ?? concurrency))
        // side by side: while Redis is away each of them is late, and the app starts all the same
        await Promise.all(this.#ownSchedulers().map((scheduler) => this.#register(scheduler)))
        this.#started = true
        const queues = this.worked()
        const { metrics } = this.#host
        metrics.backlog(() => this.#transport.backlog(queues))
        const reader = new QueueStateReader(this.#manager, this.#options.schema, this.#host, this.#transport)
        metrics.state?.(() => reader.read(queues, this.#ownSchedulers()))
    }

    /** The running jobs settle in this phase, for the next one takes the database away. */
    async beforeApplicationShutdown(): Promise<void> {
        this.#started = false
        try {
            await this.#transport.drain()
        } finally {
            await Promise.all([...this.#handlers.values()].map(async (handler) => { await handler.letGo?.() }))
        }
    }

    async #settle(handler: QueueHandler, delivery: QueueDelivery): Promise<QueueHandling> {
        const tick = delivery.registered === true ? tickOf(delivery.id) : null
        if (tick !== null && !this.#ownSchedulers().some(({ id }) => id === tick.schedulerId)) return this.#foreignTick(delivery, tick)
        const handling = await handler.handle(delivery)
        const row = outboxDeliveryOf(delivery.id)
        if (handling !== undefined || row === null) return handling
        await callFunction(this.#manager, this.#options.schema, "queue_end", [row.id, row.resumeCount, this.#host.clock.now()]).catch((cause: unknown) => {
            // the job is over, so the delivery does not come back for this: the relay hands the row over again, and its claim answers that it is over
            this.#host.logger.error(QUEUE_LOG_EVENTS.EndNotRecorded, cause, { queue: delivery.queue, jobId: delivery.id })
        })
        return undefined
    }

    /**
     * The tick of a schedule that a process of the app registered and this one does not have. In a rollout the build that has it takes the tick; when it still comes here `FOREIGN_TICK_MS` after this process
     * first saw it, the schedule was dropped from the app, and the broker, which keeps it, would fire it for ever.
     */
    async #foreignTick({ id, queue }: QueueDelivery, { schedulerId }: DeliveryTick): Promise<QueueHandling> {
        const now = this.#host.clock.now().getTime()
        // one that another process took does not come back: its note goes with the next foreign tick
        for (const [seen, since] of this.#foreignSince) if (since > now || now - since > 2 * FOREIGN_TICK_MS) this.#foreignSince.delete(seen)
        const since = this.#foreignSince.get(id) ?? now
        this.#foreignSince.set(id, since)
        if (now - since < FOREIGN_TICK_MS) return { afterMs: FOREIGN_TICK_WAIT_MS, reason: "foreign-tick" }
        this.#foreignSince.delete(id)
        await this.#transport.dropScheduler(queue, schedulerId)
        this.#host.logger.warn(QUEUE_LOG_EVENTS.SchedulerDropped, { queue, scheduler: schedulerId })
        return undefined
    }

    /** True when it could be registered; an app starts without a schedule, and the relay tries again. */
    async #register(scheduler: QueueSchedulerDefinition): Promise<boolean> {
        try {
            await this.#transport.upsertScheduler(scheduler, true)
            return true
        } catch (cause) {
            this.#host.logger.error(QUEUE_LOG_EVENTS.SchedulerFailed, cause, { scheduler: scheduler.id })
            return false
        }
    }

    #ownSchedulers(): readonly QueueSchedulerDefinition[] {
        return this.#schedulers.filter(({ queue }) => this.#works(queue))
    }

    #works(queue: string): boolean {
        const { only, skip } = this.#options.queues
        if (queue === PARKED_JOBS_SWEEP_QUEUE) return true
        return only === undefined ? skip?.includes(queue) !== true : only.includes(queue)
    }
}
