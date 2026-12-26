import assert from "node:assert/strict"
import { after, before, it } from "node:test"
import { Redis } from "ioredis"
import { DEFAULT_HOST } from "../src/host.ts"
import type { JobsLogFields } from "../src/host.ts"
import { bullmqFactory } from "../src/queue/bullmq.factory.ts"
import { BullmqTransport } from "../src/queue/bullmq.transport.ts"
import { PARKED_JOBS_SWEEP_QUEUE } from "../src/queue/queue.policy.ts"
import type { JobRetentionPolicy } from "../src/retention.ts"
import { ProofApp, ProofClock, openRows } from "./queue-app.ts"
import { startWorld, until } from "./world.ts"
import type { ProofStore, ProofWorld } from "./world.ts"

let world: ProofWorld
let store: ProofStore

before(async () => {
    world = await startWorld()
    store = await world.store()
})
after(() => world.stop())

const DAY = 86_400
const keeping = (completedCount: number, failedCount: number): JobRetentionPolicy => ({ default: { completedSeconds: DAY, failedSeconds: DAY, completedCount, failedCount, doneDays: 7 }, kinds: {} })

/** The transport alone, and what it logs. */
const transportOf = (prefix: string, more: { readonly retention?: JobRetentionPolicy; readonly username?: string } = {}) => {
    const lines: { readonly event: string; readonly fields: JobsLogFields | undefined }[] = []
    const logger = {
        info: () => undefined,
        warn: (event: string, fields?: JobsLogFields) => { lines.push({ event, fields }) },
        error: (event: string, _cause: unknown, fields?: JobsLogFields) => { lines.push({ event, fields }) },
    }
    const { host, port } = world.redis
    const { username, retention } = more
    const factory = username === undefined ? bullmqFactory : {
        ...bullmqFactory,
        queue: (name: string, options: Parameters<typeof bullmqFactory.queue>[1]) => bullmqFactory.queue(name, { ...options, connection: { ...options.connection, username, password: "proof" } as typeof options.connection }),
    }
    const transport = new BullmqTransport({ schema: store.schema, redis: { host, port, db: 0, prefix }, ...(retention === undefined ? {} : { retention }) }, store.manager, factory, { ...DEFAULT_HOST, logger })
    return { transport, lines }
}

const keyOf = (prefix: string, queue: string, end: string): string => `${prefix}:${store.database}:${store.schema}:${queue}:${end}`

it("finished work holds no more of Redis than its count, however much of it ran within its time", async (t) => {
    const { transport } = transportOf("kept", { retention: keeping(20, 5) })
    t.after(() => transport.close())
    let ran = 0
    await transport.work({ queue: "orders", handle: ({ payload }) => {
        ran += 1
        return Reflect.get(payload, "bad") === true ? Promise.reject(new Error("no")) : Promise.resolve(undefined)
    } }, 10)
    for (let n = 0; n < 2000; n += 1) await transport.add({ queue: "orders", jobId: `job-${String(n)}`, job: "orders", payload: { n }, correlationId: "proof", workspaceId: null, dueAt: 0 })
    await until("every job ran", () => ran === 2000)
    const { client } = world.redis
    await until("the counts are kept", async () => (await client.zcard(keyOf("kept", "orders", "completed"))) === 20)
    assert.equal((await client.keys(keyOf("kept", "orders", "job-*"))).length, 20, "the jobs themselves are gone too")
    assert.ok((await client.xlen(keyOf("kept", "orders", "events"))) <= 300, "the list of events nobody reads stays short")
})

it("a job whose finished copy was already dropped is done once, and its row ends", async (t) => {
    const app = new ProofApp(world, store, "dropped", new ProofClock(), {}, keeping(1, 1))
    t.after(() => app.stop())
    const ran = new Map<string, number>()
    app.works("bills", ({ payload }) => {
        const n = String(Reflect.get(payload, "n"))
        ran.set(n, (ran.get(n) ?? 0) + 1)
        return Promise.resolve(undefined)
    })
    for (let n = 0; n < 60; n += 1) await app.write("bills", { n })
    await app.start()
    await until("every row has ended", async () => (await openRows(store)) === 0)
    assert.deepEqual([ran.size, [...ran.values()].filter((times) => times !== 1)], [60, []])
})

it("a queue in which only the next tick of a schedule stands has no backlog, and a job that waits is one", async (t) => {
    const { transport } = transportOf("ticks")
    t.after(() => transport.close())
    await transport.upsertScheduler({ id: "sweep", queue: PARKED_JOBS_SWEEP_QUEUE, everyMs: 3_600_000 })
    await transport.upsertScheduler({ id: "night", queue: PARKED_JOBS_SWEEP_QUEUE, cron: "0 3 * * *" })
    const backlog = async (): Promise<number | undefined> => (await transport.backlog([PARKED_JOBS_SWEEP_QUEUE]))[0]?.count
    // the first tick of an interval is due at once: it is worked off here
    let ran = 0
    await transport.work({ queue: PARKED_JOBS_SWEEP_QUEUE, handle: () => { ran += 1; return Promise.resolve(ran > 1 ? { afterMs: 3_600_000, reason: "slot" } : undefined) } }, 1)
    await until("the first tick ran", () => ran === 1)
    await until("nothing waits", async () => (await backlog()) === 0)
    await transport.add({ queue: PARKED_JOBS_SWEEP_QUEUE, jobId: "one", job: "one", payload: {}, correlationId: "proof", workspaceId: null, dueAt: 0 })
    await until("the job was handed back", () => ran === 2)
    await until("a job that was handed back waits", async () => (await backlog()) === 1)
})

it("a Redis that refuses CLIENT LIST works jobs all the same, and says once that a number is missing", async (t) => {
    await world.redis.client.call("ACL", "SETUSER", "managed", "on", ">proof", "~*", "&*", "+@all", "-client|list")
    const { transport, lines } = transportOf("managed", { username: "managed" })
    const observer = new Redis({ host: world.redis.host, port: world.redis.port, username: "managed", password: "proof" })
    t.after(async () => { observer.disconnect(); await transport.close() })
    await assert.rejects(observer.call("CLIENT", "LIST"), /NOPERM/u, "the Redis of this case really refuses")
    let ran = 0
    await transport.work({ queue: "orders", handle: () => { ran += 1; return Promise.resolve(undefined) } }, 1)
    assert.equal(await transport.ensure({ queue: "orders", jobId: "one", job: "orders", payload: {}, correlationId: "proof", workspaceId: null, dueAt: 0 }), "added")
    await until("the job ran", () => ran === 1)
    assert.deepEqual([await transport.isWorked("orders"), await transport.isWorked("mail")], [undefined, undefined])
    assert.deepEqual(lines.map(({ event }) => event), ["queue.workers.not-told"])
})
