import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from "@nestjs/common"
import type { EntityManager } from "typeorm"
import { InjectClock, type Clock } from "@modules/platform/clock"
import { callDbFunction } from "@modules/platform/database"
import { InjectCorrelationRunner, InjectLogger, type CorrelationRunner, type Logger } from "@modules/platform/logging"
import { eachInOrder } from "@modules/platform/primitives"
import type { QueueDelivery, QueueHandler, QueueHandling, QueueSchedulerDefinition } from "./queue.contracts"
import { InjectQueueOptions, InjectQueueRelayManagers, InjectQueueTransport } from "./queue.decorators"
import { QueueLogEvent } from "./queue.log-events"
import type { QueueOptions } from "./queue.options"
import { outboxDeliveryOf } from "./queue.policy"
import type { QueueRedelivery, QueueWorkerRegistry } from "./queue.port"
import type { QueueTransport } from "./queue-transport.port"

@Injectable()
/**
 * The consuming side of the queues: the registry the processors fill, the workers and schedulers started when the app has
 * registered every handler, and the redelivery of a parked job. A scheduler that cannot be registered is logged and does not stop the
 * app: the relay registers it again with its next look.
 *
 * A handler that returns without a deferral has said that its job is over, done or parked: only then the outbox row of the delivery ends. A throw or a deferral leaves it open.
 */
export class QueueWorkerService implements QueueWorkerRegistry, QueueRedelivery, OnApplicationBootstrap, OnApplicationShutdown {
    private readonly handlers = new Map<string, QueueHandler>()
    private started = false

    constructor(
        @InjectQueueOptions() private readonly options: QueueOptions,
        @InjectQueueTransport() private readonly transport: QueueTransport,
        @InjectLogger() private readonly logger: Logger,
        @InjectCorrelationRunner() private readonly correlation: CorrelationRunner,
        @InjectClock() private readonly clock: Clock,
        @InjectQueueRelayManagers() private readonly managers: ReadonlyArray<EntityManager>,
    ) {}

    /** Registers the handler under the queue it names; a second handler for the same queue replaces the first. */
    add(handler: QueueHandler): void {
        this.handlers.set(handler.queue, {
            queue: handler.queue,
            handle: (delivery) => this.correlation.run(delivery.correlationId, () => this.settle(handler, delivery)),
        })
    }

    private async settle(handler: QueueHandler, delivery: QueueDelivery): Promise<QueueHandling> {
        const handling = await handler.handle(delivery)
        const row = outboxDeliveryOf(delivery.id)
        if (handling !== undefined || row === null) return handling
        await eachInOrder(this.managers, async (manager) => {
            await callDbFunction(manager, `${this.options.schema}.queue_end`, [row.id, row.resumeCount, this.clock.now()])
        }).catch((cause: unknown) => {
            // the job is over and the delivery must not come back for this: the relay asks for the row again and finds it over
            this.logger.error(QueueLogEvent.EndNotRecorded, cause, { queue: delivery.queue, jobId: delivery.id })
        })
        return handling
    }

    private register(scheduler: QueueSchedulerDefinition): Promise<void> {
        return this.transport.upsertScheduler(scheduler).catch((cause: unknown) => {
            this.logger.error(QueueLogEvent.SchedulerFailed, cause, { scheduler: scheduler.id })
        })
    }

    /** Registers again each scheduler the broker no longer holds: it lies nowhere else, so a broker that lost its data would fire no tick until the next boot. */
    async keepSchedulers(): Promise<void> {
        if (!this.started) return
        await eachInOrder(this.options.schedulers, async (scheduler) => {
            if (await this.transport.holdsScheduler(scheduler)) return
            await this.register(scheduler)
            this.logger.warn(QueueLogEvent.SchedulerRestored, { scheduler: scheduler.id })
        })
    }

    /** Adds the delivery under its new id and resolves once Redis holds it durably, as the relay does for an outbox row. */
    async redeliver(queue: string, deliveryId: string, payload: object, correlationId: string): Promise<void> {
        await this.transport.add(queue, deliveryId, payload, correlationId)
        await this.transport.persist([{ queue, jobId: deliveryId }])
    }

    /** Starts one worker per registered queue, then registers the schedulers of the options. */
    async onApplicationBootstrap(): Promise<void> {
        await eachInOrder([...this.handlers.values()], (handler) =>
            this.transport.work(handler, this.options.concurrency),
        )
        await eachInOrder(this.options.schedulers, (scheduler) => this.register(scheduler))
        this.started = true
    }

    /** Closes the workers and the queues. */
    async onApplicationShutdown(): Promise<void> {
        await this.transport.close()
    }
}
