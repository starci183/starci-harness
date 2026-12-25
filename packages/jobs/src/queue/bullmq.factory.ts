import { DelayedError, Queue, Worker } from "bullmq"
import { Redis } from "ioredis"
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

/**
 * BullMQ connects the client of a paused worker again behind its last job, also when the worker was closed meanwhile. In that moment the first connection may still be closing, and the second one is then
 * out of reach of every `disconnect` and holds the process open. A worker that closes connects no more.
 */
class ClosingWorker extends Worker<object> {
    override close(force?: boolean): Promise<void> {
        this.backend.reconnectBlocking = () => Promise.resolve()
        return super.close(force)
    }
}

/** Builds the real clients. */
export const bullmqFactory: QueueFactory = {
    client: ({ connection }) => new Redis(connection),
    queue: (name, options) => new Queue<object>(name, options),
    worker: (name, processor, options) => new ClosingWorker(name, runBullmqJob(processor), options),
}
