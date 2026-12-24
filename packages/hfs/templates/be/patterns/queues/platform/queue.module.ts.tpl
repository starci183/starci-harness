import { Module, type DynamicModule } from "@nestjs/common"
import { DelayedError, Queue, Worker } from "bullmq"
import type { EntityManager } from "typeorm"
import {
    QUEUE_FACTORY,
    QUEUE_OUTBOX,
    QUEUE_REDELIVERY,
    QUEUE_RELAY_MANAGERS,
    QUEUE_TRANSPORT,
    QUEUE_WORKER_REGISTRY,
} from "./queue.decorators"
import { ConfigurableModuleClass, OPTIONS_TYPE } from "./queue.module-definition"
import { BullmqQueueTransportClient } from "./bullmq-queue-transport.client"
import type {
    BullmqConnection,
    BullmqJobData,
    BullmqProcessor,
    BullmqQueue,
    BullmqWorker,
    BullmqWorkerOptions,
} from "./queue-transport.port"
import { QueueOutboxService } from "./queue-outbox.service"
import { QueueRelayService } from "./queue-relay.service"
import { QueueWorkerService } from "./queue-worker.service"

@Module({})
/** The queues of a service: the outbox writer, its relay into BullMQ, the workers and the schedulers, registered once per app over the connections that hold an outbox. */
export class QueueModule extends ConfigurableModuleClass {
    /** Registers the capability once per app that enqueues or processes jobs. */
    static register(options: typeof OPTIONS_TYPE): DynamicModule {
        const base = super.register(options)
        const writerProviders = [
            ...(base.providers ?? []),
            QueueOutboxService,
            { provide: QUEUE_OUTBOX, useExisting: QueueOutboxService },
        ]
        if (options.outboxOnly === true) {
            return {
                ...base,
                providers: writerProviders,
                exports: [QUEUE_OUTBOX],
            }
        }
        return {
            ...base,
            providers: [
                ...writerProviders,
                {
                    provide: QUEUE_RELAY_MANAGERS,
                    useFactory: (...managers: Array<EntityManager>) => managers,
                    inject: [...options.connections],
                },
                {
                    provide: QUEUE_FACTORY,
                    useValue: {
                        queue: (name: string, options: BullmqConnection): BullmqQueue =>
                            new Queue<object>(name, options),
                        worker: (
                            name: string,
                            processor: BullmqProcessor,
                            options: BullmqWorkerOptions,
                        ): BullmqWorker =>
                            new Worker<BullmqJobData>(
                                name,
                                async (job, token) => {
                                    const deferral = await processor(job)
                                    if (deferral === undefined) return
                                    await job.moveToDelayed(deferral.redeliverAt.getTime(), token)
                                    // BullMQ's own signal that the job was moved and must be neither completed nor failed.
                                    throw new DelayedError()
                                },
                                options,
                            ),
                    },
                },
                BullmqQueueTransportClient,
                { provide: QUEUE_TRANSPORT, useExisting: BullmqQueueTransportClient },
                QueueRelayService,
                QueueWorkerService,
                { provide: QUEUE_WORKER_REGISTRY, useExisting: QueueWorkerService },
                { provide: QUEUE_REDELIVERY, useExisting: QueueWorkerService },
            ],
            exports: [QUEUE_OUTBOX, QUEUE_WORKER_REGISTRY, QUEUE_REDELIVERY, QUEUE_TRANSPORT],
        }
    }
}
