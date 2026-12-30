import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { join } from "node:path"
import { after, before, beforeEach, describe, it } from "node:test"
import { promisify } from "node:util"
import { Queue, Worker } from "bullmq"
import type { Job } from "bullmq"
import { Redis } from "ioredis"
import { bullmqFactory } from "../src/queue/bullmq.factory.ts"
import {
    JOBS_TEST_ERROR_CODES, JobsTestError, addDelivery, delayedDeliveryIds, deliveryCounts, deliveryState, endDeliveryLocks, findDelivery, giveUpDelivery, loseBroker, pauseQueue,
    promoteDueDeliveries, removeDelivery, removeQueue, removeSchedule, resumeQueue, schedulesOf, setSchedule, workersOf,
} from "../src/testing/index.ts"
import type { BrokerLoss, TestBroker } from "../src/testing/index.ts"
import { startRedis, until } from "./world.ts"
import type { ProofBroker } from "./world.ts"

let redis: ProofBroker

before(async () => { redis = await startRedis() })
after(() => redis.stop())
beforeEach(() => redis.client.flushall())

const brokerOf = (prefix: string, db = 0): TestBroker => ({ redisUrl: `redis://127.0.0.1:${String(redis.port)}/${String(db)}`, prefix })
const codeIs = (code: string) => (error: unknown): boolean => error instanceof JobsTestError && error.code === code

/** A consumer of the proof itself on a queue, closed when the work is over. */
const asWorker = async <T>(prefix: string, name: string, work: (worker: Worker) => Promise<T>): Promise<T> => {
    const worker = new Worker(name, undefined, { prefix, connection: { host: redis.host, port: redis.port, maxRetriesPerRequest: null } })
    try {
        await worker.waitUntilReady()
        return await work(worker)
    } finally {
        await worker.close(true)
    }
}

const asQueue = async <T>(prefix: string, name: string, work: (queue: Queue) => Promise<T>): Promise<T> => {
    const queue = new Queue(name, { prefix, connection: { host: redis.host, port: redis.port } })
    try {
        await queue.waitUntilReady()
        return await work(queue)
    } finally {
        await queue.close()
    }
}

const take = async (worker: Worker): Promise<Job> => {
    const job = (await worker.getNextJob("proof", { block: false })) as Job | undefined
    assert.ok(job, "a delivery was there to take")
    return job
}

describe("the delayed deliveries", () => {
    it("answers the ids of the queues named, ticks included, and of no other queue", async () => {
        const broker = brokerOf("delayed")
        await addDelivery(broker, "one", { id: "a", job: "probe", delayMs: 60_000 })
        await addDelivery(broker, "two", { id: "b", job: "probe", delayMs: 60_000 })
        await addDelivery(broker, "two", { id: "now", job: "probe" })
        await addDelivery(broker, "other", { id: "c", job: "probe", delayMs: 60_000 })
        await asQueue("delayed", "two", (queue) => queue.upsertJobScheduler("night", { pattern: "0 3 * * *" }, { name: "probe" }))
        const ids = await delayedDeliveryIds(broker, ["one", "two"])
        assert.deepEqual([ids.length, ids.slice(0, 2), ids[2]?.startsWith("repeat:night:")], [3, ["a", "b"], true])
    })
})

describe("promoting what is due", () => {
    const at = new Date(Date.UTC(2035, 0, 1))
    const upTo = new Date(at.getTime() + 60_000)

    it("promotes the due deliveries and the past ticks in both id forms, and no other", async () => {
        const broker = brokerOf("due")
        const early = ["earlier", "repeat%3Apast%3A1", "current", "repeat:past:2"]
        for (const id of early) await addDelivery(broker, "work", { id, job: "probe", at, delayMs: id === "earlier" || id.startsWith("repeat") ? 60_000 : 120_000 })
        await addDelivery(broker, "work", { id: "repeat%3Alater%3A1", job: "probe", at, delayMs: 120_000 })
        assert.equal(await promoteDueDeliveries(broker, ["work"], { upTo, due: ["current", "not-there"] }), 3)
        assert.deepEqual(await delayedDeliveryIds(broker, ["work"]), ["earlier", "repeat%3Alater%3A1"])
        for (const id of ["current", "repeat%3Apast%3A1", "repeat:past:2"]) assert.equal(await deliveryState(broker, "work", id), "waiting")
        assert.equal(await promoteDueDeliveries(broker, ["work"], { upTo, due: ["current"] }), 0)
    })

    /** Runs `meanwhile` between the read of the delayed set and the promotion, which is when a worker can take the delivery. */
    const raced = async (prefix: string, meanwhile: (queue: Queue, job: Job) => Promise<void>): Promise<number> => {
        const broker = brokerOf(prefix)
        await addDelivery(broker, "work", { id: "contested", job: "probe", delayMs: 3_600_000 })
        const read = Reflect.get(Redis.prototype, "zrange") as (...args: unknown[]) => Promise<string[]>
        let isDone = false
        Reflect.set(Redis.prototype, "zrange", async function (this: Redis, ...args: unknown[]): Promise<string[]> {
            const ids = await read.apply(this, args)
            if (!isDone && args[0] === `${prefix}:work:delayed`) {
                isDone = true
                await asQueue(prefix, "work", async (queue) => {
                    const job = (await queue.getJob("contested")) as Job
                    await meanwhile(queue, job)
                })
            }
            return ids
        })
        try {
            return await promoteDueDeliveries(broker, ["work"], { upTo: new Date(), due: ["contested"] })
        } finally {
            Reflect.set(Redis.prototype, "zrange", read)
            assert.equal(isDone, true, "the race was run")
        }
    }

    it("counts nothing when the delivery already waits", async () => {
        assert.equal(await raced("race-waiting", (_, job) => job.promote()), 0)
        assert.equal(await deliveryState(brokerOf("race-waiting"), "work", "contested"), "waiting")
    })

    it("counts nothing when a worker holds or has done the delivery", async () => {
        assert.equal(await raced("race-active", async (_, job) => {
            await job.promote()
            await asWorker("race-active", "work", take)
        }), 0)
        assert.equal(await deliveryState(brokerOf("race-active"), "work", "contested"), "active")
        assert.equal(await raced("race-done", async (_, job) => {
            await job.promote()
            await asWorker("race-done", "work", async (worker) => (await take(worker)).moveToCompleted("ok", "proof", false))
        }), 0)
        assert.equal(await deliveryState(brokerOf("race-done"), "work", "contested"), "completed")
    })

    it("throws when the delivery has failed meanwhile", async () => {
        await assert.rejects(raced("race-failed", async (_, job) => {
            await job.promote()
            await asWorker("race-failed", "work", async (worker) => (await take(worker)).moveToFailed(new Error("no"), "proof", false))
        }), /not in the delayed state/u)
    })
})

describe("giving a delivery up", () => {
    it("leaves the next delivery of the queue failed after one try", async () => {
        const broker = brokerOf("given")
        await asQueue("given", "work", (queue) => queue.add("probe", {}, { jobId: "one", attempts: 5 }))
        assert.equal(await giveUpDelivery(broker, "work"), "one")
        assert.equal(await deliveryState(broker, "work", "one"), "failed")
        assert.deepEqual(await deliveryCounts(broker, "work"), { waiting: 0, delayed: 0, active: 0, completed: 0, failed: 1 })
    })

    it("refuses with a typed error when the queue holds none that waits", async () => {
        const broker = brokerOf("given")
        await assert.rejects(giveUpDelivery(broker, "work"), codeIs(JOBS_TEST_ERROR_CODES.NoDelivery))
        await addDelivery(broker, "work", { id: "later", job: "probe", delayMs: 60_000 })
        await assert.rejects(giveUpDelivery(broker, "work"), codeIs(JOBS_TEST_ERROR_CODES.NoDelivery))
        assert.equal(await deliveryState(broker, "work", "later"), "delayed")
    })
})

describe("losing the broker", () => {
    const NEIGHBOURS = ["app-10:q:1", "app-1x:q:1", "app:q:1", "app-1", "other:app-1:q"]

    const fill = async (db: number): Promise<void> => {
        await redis.client.select(db)
        const own = Array.from({ length: 1200 }, (_, n) => [`app-1:q:${String(n)}`, "x"]).flat()
        await redis.client.mset(...own, ...NEIGHBOURS.flatMap((key) => [key, "x"]))
        await redis.client.select(0)
    }
    const sizeOf = async (db: number): Promise<number> => {
        await redis.client.select(db)
        const size = await redis.client.dbsize()
        await redis.client.select(0)
        return size
    }

    it("by prefix deletes the keys of that prefix alone", async () => {
        await fill(0)
        await loseBroker(brokerOf("app-1"), { prefix: "app-1" })
        assert.deepEqual((await redis.client.keys("*")).sort(), [...NEIGHBOURS].sort())
    })

    it("takes a wildcard in the prefix literally", async () => {
        await fill(0)
        await redis.client.set("app-*:q", "x")
        await loseBroker(brokerOf("app-*"), { prefix: "app-*" })
        assert.equal(await sizeOf(0), 1200 + NEIGHBOURS.length)
    })

    it("by database empties the database of the address and no other", async () => {
        await fill(0)
        await fill(1)
        await loseBroker(brokerOf("app-1", 1), { database: 1 })
        assert.deepEqual([await sizeOf(0), await sizeOf(1)], [1200 + NEIGHBOURS.length, 0])
    })

    it("refuses a missing or wrong name and deletes nothing", async () => {
        await fill(0)
        await fill(1)
        const wrong = [undefined, {}, { prefix: "app" }, { prefix: "app-10" }, { prefix: "*" }, { database: 0 }, { database: "1" }, { prefix: "app-1", database: 1 }]
        for (const loss of wrong) await assert.rejects(loseBroker(brokerOf("app-1", 1), loss as BrokerLoss), codeIs(JOBS_TEST_ERROR_CODES.LossRefused), JSON.stringify(loss))
        assert.deepEqual([await sizeOf(0), await sizeOf(1)], [1200 + NEIGHBOURS.length, 1200 + NEIGHBOURS.length])
    })

    it("does not empty database 0 when the Redis lacks the database of the address", async () => {
        await fill(0)
        await assert.rejects(loseBroker(brokerOf("app-1", 99), { database: 99 }), codeIs(JOBS_TEST_ERROR_CODES.BrokerUnreachable))
        await assert.rejects(loseBroker(brokerOf("app-1", 99), { prefix: "app-1" }), codeIs(JOBS_TEST_ERROR_CODES.BrokerUnreachable))
        assert.equal(await sizeOf(0), 1200 + NEIGHBOURS.length)
    })
})

describe("the other calls on a queue", () => {
    it("pauses, resumes, finds, removes and counts", async () => {
        const broker = brokerOf("plain")
        await pauseQueue(broker, "work")
        await addDelivery(broker, "work", { id: "one", job: "probe", data: { n: 1 } })
        await assert.rejects(giveUpDelivery(broker, "work"), codeIs(JOBS_TEST_ERROR_CODES.NoDelivery))
        assert.deepEqual(await findDelivery(broker, "work", "one"), { id: "one", job: "probe", data: { n: 1 } })
        assert.equal((await deliveryCounts(broker, "work")).waiting, 1)
        await resumeQueue(broker, "work")
        assert.equal(await removeDelivery(broker, "work", "one"), true)
        assert.equal(await removeDelivery(broker, "work", "one"), false)
        assert.equal(await findDelivery(broker, "work", "one"), null)
        assert.equal(await deliveryState(broker, "work", "one"), "unknown")
    })

    it("writes schedules as the package reads them, and drops them", async () => {
        const broker = brokerOf("plain")
        await setSchedule(broker, "work", { id: "sweep", job: "probe", everyMs: 3_600_000 })
        assert.deepEqual(await schedulesOf(broker, "work"), [{ id: "sweep", job: "probe" }])
        const data = await asQueue("plain", "work", async (queue) => (await queue.getJobScheduler("sweep"))?.template?.data as unknown)
        assert.deepEqual(data, { schema: "starci/queue", kind: "scheduled", job: "probe", payload: {} })
        assert.equal(await removeSchedule(broker, "work", "sweep"), true)
        assert.deepEqual(await schedulesOf(broker, "work"), [])
    })

    it("sees a worker, ends its locks and takes the queue away without its neighbour", async () => {
        const broker = brokerOf("plain")
        await addDelivery(broker, "work", { id: "held", job: "probe" })
        await addDelivery(broker, "kept", { id: "one", job: "probe" })
        const worker = bullmqFactory.worker("work", () => new Promise(() => undefined), { prefix: "plain", connection: { host: redis.host, port: redis.port, db: 0, maxRetriesPerRequest: null }, concurrency: 1, maxStalledCount: 1 })
        try {
            await until("the delivery runs", async () => (await deliveryState(broker, "work", "held")) === "active")
            assert.equal((await workersOf(broker, "work")).length, 1)
            assert.equal(await endDeliveryLocks(broker, "work"), 1)
            assert.equal(await redis.client.exists("plain:work:held:lock"), 0)
            assert.equal(await redis.client.sismember("plain:work:stalled", "held"), 1)
        } finally {
            await worker.close(true)
        }
        await removeQueue(broker, "work")
        assert.deepEqual(await redis.client.keys("plain:work:*"), [])
        assert.equal(await deliveryState(broker, "kept", "one"), "waiting")
    })
})

describe("handles", () => {
    const connected = async (): Promise<number> => Number(/connected_clients:(\d+)/u.exec(await redis.client.info("clients"))?.[1])

    it("leaves no connection at the Redis after a call, failed or not", async () => {
        const broker = brokerOf("open")
        const before = await connected()
        await addDelivery(broker, "work", { id: "one", job: "probe" })
        await giveUpDelivery(broker, "work")
        await assert.rejects(giveUpDelivery(broker, "work"))
        await assert.rejects(addDelivery(broker, "a:b", { id: "two", job: "probe" }))
        await until("the connections are gone", async () => (await connected()) === before, 5_000)
    })

    it("lets a process that made every call end by itself", async () => {
        const { stdout } = await promisify(execFile)(process.execPath, [join(import.meta.dirname, "testing-handles.process.ts"), String(redis.port)], { timeout: 60_000 })
        assert.equal(stdout, "every call returned\n")
    })
})
