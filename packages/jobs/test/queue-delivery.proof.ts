import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, afterEach, before, beforeEach, describe, it } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { callFunction } from "../src/database.ts"
import { QUEUE_LOG_EVENTS } from "../src/queue/queue.log-events.ts"
import { FOLLOW_AFTER_MS, FOLLOW_EVERY_MS } from "../src/queue/queue.policy.ts"
import { openRows, ProofApp, ProofClock } from "./queue-app.ts"
import { startWorld, until } from "./world.ts"
import type { ProofStore, ProofWorld } from "./world.ts"

const LOST = FOLLOW_AFTER_MS + FOLLOW_EVERY_MS + 1000

void describe("a job on its way, on a real Postgres and Redis", () => {
    let world: ProofWorld
    let store: ProofStore
    let clock: ProofClock
    let prefix: string
    const apps: ProofApp[] = []
    const app = (options: ConstructorParameters<typeof ProofApp>[4] = {}): ProofApp => {
        const made = new ProofApp(world, store, prefix, clock, options)
        apps.push(made)
        return made
    }
    const sent = (count: number): Promise<void> =>
        until(`${String(count)} rows handed over`, async () => {
            const [row] = await store.admin<{ readonly sent: number }>("select count(*)::int as sent from app_jobs.queue where sent_at is not null")
            return row?.sent === count
        })

    before(async () => { world = await startWorld() })
    after(async () => { await world.stop() })
    beforeEach(async () => {
        store = await world.store()
        clock = new ProofClock()
        prefix = `proof-${randomUUID()}`
    })
    afterEach(async () => {
        for (const running of apps.splice(0)) await running.stop()
        await store.close()
    })

    void it("a job the broker lost before a worker took it is still done, once, and so is the schedule it lost", async () => {
        const schedulers = [{ queue: "sweep", id: "sweep", everyMs: 3_600_000 }]
        const relay = await app({ schedulers }).start()
        for (const n of [1, 2, 3]) await relay.write("orders", { n })
        await sent(3)
        // Redis has said by then that it wrote them down
        await sleep(2500)
        await world.loseBroker()
        assert.equal(await world.redis.client.dbsize(), 0)

        const done: unknown[] = []
        await app().works("orders", (delivery) => { done.push(delivery.payload); return Promise.resolve(undefined) }).start()
        await sleep(1000)
        assert.deepEqual(done, [], "nobody is told of a job the broker lost")
        clock.pass(LOST)
        await until("the lost jobs are done", async () => (await openRows(store)) === 0)
        assert.deepEqual(done.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))), [{ n: 1 }, { n: 2 }, { n: 3 }])
        await until("the schedule is back", () => relay.transport.holdsScheduler({ queue: "sweep", id: "sweep", everyMs: 3_600_000 }))
        assert.ok(relay.events.includes(QUEUE_LOG_EVENTS.SchedulerRestored))
    })

    void it("a job the broker lost before it wrote its file is handed over again within seconds, on the same clock", async () => {
        const relay = await app().start()
        let rounds = 0
        // now and then the write to the file comes before the loss
        while (!relay.events.includes(QUEUE_LOG_EVENTS.HandedAgain) && rounds < 10) {
            rounds += 1
            await relay.write("orders", { n: rounds })
            await sent(rounds)
            await world.loseBroker()
            await sleep(1500)
        }
        assert.ok(relay.events.includes(QUEUE_LOG_EVENTS.HandedAgain), `not in ${String(rounds)} rounds`)
        const done: unknown[] = []
        await app().works("orders", (delivery) => { done.push(delivery.payload); return Promise.resolve(undefined) }).start()
        await until("the last lost job is done", () => done.some((payload) => JSON.stringify(payload) === JSON.stringify({ n: rounds })))
    })

    void it("a job delivered a second time while its first run goes on waits for it and does not run again", async () => {
        let runs = 0
        let finish = (): void => undefined
        const gate = new Promise<void>((resolve) => { finish = resolve })
        const worker = await app().works("orders", async () => { runs += 1; await gate; return undefined }).start()
        await worker.write("orders", {})
        await until("the first run", () => runs === 1)
        await world.loseBroker()
        clock.pass(LOST)
        const handedBack = (): number => worker.events.filter((event) => event === QUEUE_LOG_EVENTS.Deferred).length
        await until("the second delivery is handed back", () => handedBack() > 0)
        const before = handedBack()
        await sleep(1000)
        assert.ok(handedBack() - before <= 10, "each time it waits its tenth of a second")
        assert.equal(runs, 1)
        finish()
        await until("the row is over", async () => (await openRows(store)) === 0)
        await sleep(500)
        assert.equal(runs, 1)
    })

    void it("a job delivered again after it was done does not run again", async () => {
        const seen: string[] = []
        const worker = await app().works("orders", (delivery) => { seen.push(delivery.id); return Promise.resolve(undefined) }).start()
        await worker.write("orders", {})
        await until("the job is done", async () => (await openRows(store)) === 0)
        await world.loseBroker()
        const [jobId = ""] = seen
        await worker.transport.add({ queue: "orders", job: "orders", jobId, payload: {}, correlationId: "proof", workspaceId: null, dueAt: 0 })
        await until("the broker has worked it off", async () => (await world.redis.client.zcard(`${prefix}:${store.database}:${store.schema}:orders:completed`)) === 1)
        assert.deepEqual(seen, [jobId])
    })

    void it("a delivery handed back comes again after its wait, more often than the broker tries a failing one, and its row stays open", async () => {
        const at: number[] = []
        const held = app()
        held.workers.add({ queue: "orders", handle: () => { at.push(Date.now()); return Promise.resolve(at.length <= 8 ? { afterMs: 200, reason: "proof" } : undefined) } })
        await held.start()
        await held.write("orders", {})
        await until("the first delivery", () => at.length >= 2)
        assert.equal(await openRows(store), 1)
        await until("the last delivery", async () => (await openRows(store)) === 0)
        assert.equal(at.length, 9)
        for (const [index, instant] of at.entries()) if (index > 0) assert.ok(instant - (at[index - 1] ?? 0) >= 195, `wait ${String(index)}`)
    })

    void it("a handler that throws gets its job again, and a process that is not there yet gets what was written before it", async () => {
        const writer = app()
        await writer.write("orders", {}, { notBefore: new Date(Date.now() + 1500) })
        let tries = 0
        await app().works("orders", () => Promise.resolve(undefined)).start()
        const second = app()
        second.workers.add({ queue: "mail", handle: () => { tries += 1; return tries === 1 ? Promise.reject(new Error("proof")) : Promise.resolve(undefined) } })
        await second.start()
        await writer.write("mail", {})
        await until("the mail came again", () => tries === 2)
        await until("both are over", async () => (await openRows(store)) === 0)
        const [row] = await store.admin<{ readonly early: boolean }>("select sent_at < not_before as early from app_jobs.queue where queue = 'orders'")
        assert.equal(row?.early, false, "a job is not handed over before it is due")
    })

    void it("a restore closes what was handed over and what was resumed, says what it belonged to, and leaves what never went out", async () => {
        const writer = app()
        for (const orderId of ["sent", "resumed", "waiting"]) await writer.write("orders", { orderId, note: "text" })
        await store.admin("update app_jobs.queue set sent_at = now() where payload ->> 'orderId' = 'sent'")
        await store.admin("update app_jobs.queue set resume_count = 1 where payload ->> 'orderId' = 'resumed'")
        const closed = await callFunction<{ readonly belongs: object }>(store.manager, store.schema, "queue_close_sent", [clock.now()])
        assert.deepEqual(closed.map((row) => row.belongs).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))), [{ orderId: "resumed" }, { orderId: "sent" }])
        assert.deepEqual(await store.admin("select payload ->> 'orderId' as open from app_jobs.queue where ended_at is null"), [{ open: "waiting" }])
    })

    void it("a row under a name no queue can have holds up no other row, and neither the second look nor the schedules", async () => {
        const schedulers = [{ queue: "sweep", id: "sweep", everyMs: 3_600_000 }]
        const relay = await app({ schedulers }).start()
        await store.admin("insert into app_jobs.queue (queue, job, payload, created_at, correlation_id, not_before) select 'mail:send', 'mail', '{}', now(), 'proof', now() from generate_series(1, 60)")
        for (const n of [1, 2, 3]) await relay.write("orders", { n })
        await sent(63)
        const refusals = (): number => relay.events.filter((event) => event === QUEUE_LOG_EVENTS.RowRefused).length
        assert.deepEqual([refusals(), relay.events.includes(QUEUE_LOG_EVENTS.RelayFailed)], [60, false])
        await sleep(2500)
        await world.loseBroker()
        clock.pass(LOST)
        const done: unknown[] = []
        await app().works("orders", (delivery) => { done.push(delivery.payload); return Promise.resolve(undefined) }).start()
        await until("the good ones are done", async () => (await openRows(store)) === 60)
        await until("the schedule is back", () => relay.transport.holdsScheduler({ queue: "sweep", id: "sweep", everyMs: 3_600_000 }))
        assert.equal(done.length, 3)
    })

    void it("a write that rolls back leaves no job, and one once key is one job", async () => {
        const writer = app()
        await assert.rejects(
            store.manager.transaction(async (tx) => {
                await writer.outbox.write(tx, "orders", {}, { correlationId: "proof" })
                throw new Error("rolled back")
            }),
        )
        assert.equal(await openRows(store), 0)
        assert.deepEqual([await writer.write("orders", {}, { dedupeKey: "order:1" }), await writer.write("orders", {}, { dedupeKey: "order:1" })], [true, false])
        assert.equal(await openRows(store), 1)
    })
})
