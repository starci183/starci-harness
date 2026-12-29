import { once } from "node:events"
import { Queue } from "bullmq"
import { Redis } from "ioredis"
import { JOBS_TEST_ERROR_CODES, JobsTestError } from "./testing.errors.ts"
import { targetOf } from "./testing.policy.ts"
import type { BrokerTarget } from "./testing.policy.ts"
import type { TestBroker } from "./testing.contracts.ts"

const CONNECT_MS = 10_000

/** Ends the connection and returns when its socket is closed. */
const end = async (client: Redis): Promise<void> => {
    if (client.status === "end") return
    const ended = once(client, "end")
    // a connection that is lost already cannot say goodbye
    await client.quit().catch(() => { client.disconnect() })
    await ended
}

/** Runs the work on a connection of its own to the database of the target, and closes it whatever happens. It never connects a second time: that could be another database. */
export const onRedis = async <T>(target: BrokerTarget, work: (client: Redis) => Promise<T>): Promise<T> => {
    const { tls, ...address } = target
    const client = new Redis({ ...address, ...(tls ? { tls: {} } : {}), lazyConnect: true, connectTimeout: CONNECT_MS, maxRetriesPerRequest: null, retryStrategy: () => null })
    let failure: unknown
    client.on("error", (cause) => { failure = cause })
    try {
        try {
            await client.connect()
            // a Redis without the database leaves the client on database 0 and only reports it: asked here, the refusal is thrown
            await client.select(target.db)
        } catch (cause) {
            throw new JobsTestError({ code: JOBS_TEST_ERROR_CODES.BrokerUnreachable, cause: failure ?? cause })
        }
        return await work(client)
    } finally {
        await end(client)
    }
}

/** Runs the work on one queue of the broker, and closes the queue and its connection whatever happens. */
export const onQueue = <T>(broker: TestBroker, name: string, work: (queue: Queue, client: Redis) => Promise<T>): Promise<T> =>
    onRedis(targetOf(broker), async (client) => {
        const queue = new Queue(name, { connection: client, prefix: broker.prefix })
        // a failure reaches the caller through the command that failed
        queue.on("error", () => undefined)
        try {
            await queue.waitUntilReady()
            return await work(queue, client)
        } finally {
            await queue.close()
        }
    })
