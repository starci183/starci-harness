import { ErrorCode, Worker } from "bullmq"
import type { Job } from "bullmq"
import type { Redis } from "ioredis"
import { eachInOrder } from "@starci/common"
import { onQueue, onRedis } from "./testing.connection.ts"
import { JOBS_TEST_ERROR_CODES, JobsTestError } from "./testing.errors.ts"
import { idsToPromote, lossOf, scoreUpTo, targetOf } from "./testing.policy.ts"
import type { BrokerLoss, DueDeliveries, TestBroker } from "./testing.contracts.ts"

const STRANGER = "a consumer that is not the app's"

const delayedKey = (broker: TestBroker, queue: string): string => `${broker.prefix}:${queue}:delayed`

/** The ids of the deliveries still delayed in the queues named, the scheduled ticks among them. */
export const delayedDeliveryIds = (broker: TestBroker, queues: readonly string[]): Promise<readonly string[]> =>
    onRedis(targetOf(broker), async (client) => {
        const ids: string[] = []
        await eachInOrder(queues, async (queue) => {
            ids.push(...(await client.zrange(delayedKey(broker, queue), 0, -1)))
        })
        return ids
    })

/** True when this call moved the delivery, false when a worker or the broker had moved it before. */
const promote = async (job: Job): Promise<boolean> => {
    try {
        await job.promote()
        return true
    } catch (error) {
        // the worker can take a due delivery between the read of the delayed set and this promotion
        if (!(error instanceof Error && "code" in error && error.code === ErrorCode.JobNotInState)) throw error
        const state = await job.getState()
        if (state !== "waiting" && state !== "active" && state !== "completed") throw error
        return false
    }
}

/**
 * Makes the due deliveries of the queues wait for a worker now: the delayed ones the caller calls due, and the scheduled ticks whose score is not after `upTo`. A tick has no other
 * record of when it is due than its score. Answers how many this call promoted.
 */
export const promoteDueDeliveries = async (broker: TestBroker, queues: readonly string[], { upTo, due }: DueDeliveries): Promise<number> => {
    const wanted = new Set(due)
    let promoted = 0
    await eachInOrder(queues, (name) =>
        onQueue(broker, name, async (queue, client) => {
            const key = delayedKey(broker, name)
            const past = await client.zrangebyscore(key, 0, scoreUpTo(upTo))
            const delayed = await client.zrange(key, 0, -1)
            await eachInOrder(idsToPromote(past, delayed, wanted), async (id) => {
                const job = (await queue.getJob(id)) as Job | undefined
                if (job !== undefined && (await promote(job))) promoted += 1
            })
        }),
    )
    return promoted
}

/**
 * Makes the broker give one delivery of the queue up: a consumer that is not the app's takes the next one and refuses it on its last try, so it lies there as failed.
 * Answers its id; `JOBS_TEST_NO_DELIVERY` when nothing waits (a paused queue hands nothing out).
 */
export const giveUpDelivery = (broker: TestBroker, queue: string): Promise<string> =>
    onRedis(targetOf(broker), async (client: Redis) => {
        const worker = new Worker(queue, undefined, { prefix: broker.prefix, connection: client })
        // a failure reaches the caller through the command that failed
        worker.on("error", () => undefined)
        try {
            await worker.waitUntilReady()
            const job = (await worker.getNextJob(STRANGER, { block: false })) as Job | undefined
            if (job?.id === undefined) throw new JobsTestError({ code: JOBS_TEST_ERROR_CODES.NoDelivery, params: { queue } })
            job.opts.attempts = 1
            await job.moveToFailed(new Error(STRANGER), STRANGER)
            return job.id
        } finally {
            await worker.close(true)
        }
    })

/**
 * The Redis loses what it held: the jobs, locks and schedules, as after a restore or a lost volume. The loss names what goes. `{ prefix }`, equal to the prefix of the broker,
 * deletes the keys under `<prefix>:` alone. `{ database }`, equal to the database of the address, empties that whole database. Anything else is `JOBS_TEST_LOSS_REFUSED` and deletes nothing.
 */
export const loseBroker = async (broker: TestBroker, loss: BrokerLoss): Promise<void> => {
    const { target, match } = lossOf(broker, loss)
    await onRedis(target, async (client) => {
        if (match === undefined) {
            await client.flushdb()
            return
        }
        let cursor = "0"
        do {
            const [next, keys] = await client.scan(cursor, "MATCH", match, "COUNT", 500)
            if (keys.length > 0) await client.unlink(...keys)
            cursor = next
        } while (cursor !== "0")
    })
}
