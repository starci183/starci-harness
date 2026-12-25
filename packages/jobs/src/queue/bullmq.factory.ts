import { DelayedError, Queue, Worker } from "bullmq"
import { waitOf } from "./queue.transport.ts"
import type { BullmqJob, BullmqProcessor, QueueFactory } from "./queue.transport.ts"

/** A BullMQ job that can be put back. */
export interface DelayableJob extends BullmqJob {
    /** Puts the job back until the instant, without counting a try. */
    moveToDelayed(timestamp: number, token?: string): Promise<void>
}

/** The function a BullMQ worker runs: a deferral moves the job, and `DelayedError` tells BullMQ to neither complete nor fail it. */
export const runBullmqJob =
    (processor: BullmqProcessor) =>
    async (job: DelayableJob, token?: string): Promise<void> => {
        const deferral = await processor(job)
        if (deferral === undefined) return
        await job.moveToDelayed(Date.now() + waitOf(deferral), token)
        throw new DelayedError()
    }

/** Builds the real BullMQ objects. */
export const bullmqFactory: QueueFactory = {
    queue: (name, options) => new Queue<object>(name, options),
    worker: (name, processor, options) => new Worker(name, runBullmqJob(processor), options),
}
