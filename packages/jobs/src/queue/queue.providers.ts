import type { Provider } from "@nestjs/common"
import type { EntityManager } from "typeorm"
import { JOBS_HOST } from "../host.ts"
import type { JobsHost } from "../host.ts"
import type { JobFrames } from "../live/live.frames.ts"
import { JOB_FRAMES } from "../live/live.tokens.ts"
import { bullmqFactory } from "./bullmq.factory.ts"
import { BullmqTransport } from "./bullmq.transport.ts"
import type { QueueRuntimeOptions, QueueStoreOptions } from "./queue.options.ts"
import { QueueOutboxWriter } from "./queue.outbox.ts"
import { QueueRelay } from "./queue.relay.ts"
import { QUEUE_FACTORY, QUEUE_OUTBOX, QUEUE_REDELIVERY, QUEUE_TRANSPORT, QUEUE_WORKER_REGISTRY } from "./queue.tokens.ts"
import type { QueueFactory, QueueTransport } from "./queue.transport.ts"
import { QueueWorkers } from "./queue.workers.ts"

/** The providers of a process that only writes jobs. The module they go into provides `JOBS_HOST` and `JOB_FRAMES`. */
export const queueWriterProviders = (options: QueueStoreOptions): Provider[] => [
    { provide: QUEUE_OUTBOX, useFactory: (host: JobsHost, frames: JobFrames) => new QueueOutboxWriter(options, host, frames), inject: [JOBS_HOST, JOB_FRAMES] },
]

/** The providers of a process that also relays and works them. */
export const queueRuntimeProviders = (options: QueueRuntimeOptions): Provider[] => [
    ...queueWriterProviders(options),
    { provide: QUEUE_FACTORY, useValue: bullmqFactory },
    { provide: QUEUE_TRANSPORT, useFactory: (manager: EntityManager, factory: QueueFactory, host: JobsHost) => new BullmqTransport(options, manager, factory, host), inject: [options.connection, QUEUE_FACTORY, JOBS_HOST] },
    {
        provide: QueueWorkers,
        useFactory: (manager: EntityManager, transport: QueueTransport, host: JobsHost) => new QueueWorkers(options, manager, transport, host),
        inject: [options.connection, QUEUE_TRANSPORT, JOBS_HOST],
    },
    {
        provide: QueueRelay,
        useFactory: (manager: EntityManager, transport: QueueTransport, workers: QueueWorkers, host: JobsHost) => new QueueRelay(options, manager, transport, workers, host),
        inject: [options.connection, QUEUE_TRANSPORT, QueueWorkers, JOBS_HOST],
    },
    { provide: QUEUE_WORKER_REGISTRY, useExisting: QueueWorkers },
    { provide: QUEUE_REDELIVERY, useExisting: QueueWorkers },
]
