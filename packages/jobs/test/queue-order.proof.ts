import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, afterEach, before, beforeEach, describe, it } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { callFunction } from "../src/database.ts"
import { openRows, openTransaction, ProofApp, ProofClock } from "./queue-app.ts"
import type { ProofWork } from "./queue-app.ts"
import { startWorld, until } from "./world.ts"
import type { ProofStore, ProofWorld } from "./world.ts"

/** The field of a payload, as text. */
const field = (payload: object, name: string): string => String(Object.entries(payload).find(([key]) => key === name)?.[1])

void describe("the order of jobs, on a real Postgres and Redis", () => {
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
    const waiting = (batch: number, room = 200): Promise<readonly { readonly id: string; readonly payload: object }[]> =>
        store.manager.transaction((tx) => callFunction(tx, store.schema, "queue_waiting", [batch, clock.now(), room]))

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

    /** Work that records the order of each key and how many of one ran at once. */
    const recording = (): { readonly order: Map<string, number[]>; readonly most: () => number; readonly work: ProofWork } => {
        const order = new Map<string, number[]>()
        const running = new Map<string, number>()
        let most = 0
        return {
            order,
            most: () => most,
            work: async ({ payload }) => {
                const key = field(payload, "key")
                order.set(key, [...(order.get(key) ?? []), Number(field(payload, "n"))])
                running.set(key, (running.get(key) ?? 0) + 1)
                most = Math.max(most, running.get(key) ?? 0)
                await sleep(20)
                running.set(key, (running.get(key) ?? 1) - 1)
                return undefined
            },
        }
    }

    void it("of one queue a workspace has only so many jobs at the broker, those that failed beside them, and the rest follows as they end", async () => {
        const [busy, other] = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"]
        const write = (queue: string, workspace: string | null, count: number): Promise<unknown> =>
            store.admin(
                `insert into ${store.schema}.queue (queue, job, payload, created_at, correlation_id, not_before, workspace_id) select $1, $1, '{}', $4, 'proof', $4, $2 from generate_series(1, $3::int)`,
                [queue, workspace, count, clock.now()],
            )
        const hand = (): Promise<readonly string[]> =>
            store.manager.transaction(async (tx) => {
                const rows = await callFunction<{ readonly id: string; readonly queue: string; readonly workspaceId: string | null }>(tx, store.schema, "queue_waiting", [100, clock.now(), 5])
                await callFunction(tx, store.schema, "queue_mark_sent", [rows.map(({ id }) => id), clock.now()])
                return rows.map(({ queue, workspaceId }) => `${queue} ${workspaceId === busy ? "busy" : workspaceId === other ? "other" : "nobody"}`)
            })
        const count = (handed: readonly string[], name: string): number => handed.filter((one) => one === name).length
        await write("mail", busy, 40)
        await write("sms", busy, 2)
        await write("mail", other, 3)
        await write("mail", null, 20)
        const first = await hand()
        assert.deepEqual(["mail busy", "sms busy", "mail other", "mail nobody"].map((name) => count(first, name)), [5, 2, 3, 20])
        assert.deepEqual(await hand(), [], "the room is full")
        await store.admin(`update ${store.schema}.queue set ended_at = now() where id in (select id from ${store.schema}.queue where queue = 'mail' and workspace_id = $1 and sent_at is not null limit 2)`, [busy])
        assert.deepEqual(await hand(), ["mail busy", "mail busy"])
        await store.admin(
            `insert into ${store.schema}.jobs (kind, job, job_key, workspace_id, status, fencing_token, payload, created_at, updated_at) select queue, job, id::text, workspace_id, 'failed', 1, payload, created_at, created_at from ${store.schema}.queue where queue = 'mail' and workspace_id = $1 and sent_at is not null and ended_at is null`,
            [busy],
        )
        assert.equal((await hand()).length, 5, "jobs that wait for their next try keep no other from its first")
        await store.admin(`update ${store.schema}.jobs set status = 'failed_awaiting_fix' where workspace_id = $1`, [busy])
        assert.deepEqual(await hand(), [], "the five are still open")
        await store.admin(`update ${store.schema}.queue set ended_at = now() where workspace_id = $1 and queue = 'mail' and sent_at is not null and id::text not in (select job_key from ${store.schema}.jobs)`, [busy])
        assert.equal((await hand()).length, 5, "nor do those set aside that nobody could be told of yet")
    })

    /** The id an app that numbers its workspaces from zero gives its first one. */
    const zeros = "00000000-0000-0000-0000-000000000000"
    const rowsOf = (workspace: string | null, count: number): Promise<unknown> =>
        store.admin(
            `insert into ${store.schema}.queue (queue, job, payload, created_at, correlation_id, not_before, workspace_id) select 'mail', 'mail', '{}', $3, 'proof', $3, $1 from generate_series(1, $2::int)`,
            [workspace, count, clock.now()],
        )
    const lookFor = async (): Promise<readonly string[]> => {
        const rows = await store.manager.transaction((tx) => callFunction<{ readonly workspaceId: string | null }>(tx, store.schema, "queue_waiting", [10, clock.now(), 5]))
        return rows.map(({ workspaceId }) => (workspaceId === zeros ? "zeros" : "nobody"))
    }

    void it("the rows of a closed workspace whose id is all zeros stay, and those of nobody go", async () => {
        await store.admin(`create or replace function ${store.schema}.job_workspace_inert(p_workspace_id uuid) returns boolean language sql stable as $$ select p_workspace_id = '${zeros}' $$`)
        await rowsOf(zeros, 3)
        await rowsOf(null, 1)
        assert.deepEqual(await lookFor(), ["nobody"])
    })

    void it("a workspace whose id is all zeros has its room and takes turns with the jobs of nobody", async () => {
        await rowsOf(zeros, 40)
        await rowsOf(null, 3)
        const handed = await lookFor()
        assert.deepEqual([handed.filter((one) => one === "zeros").length, handed.filter((one) => one === "nobody").length], [5, 3])
        assert.ok(handed.slice(0, 2).includes("nobody"), "nobody does not wait behind the rows written earlier")
    })

    void it("the jobs of one serial key run one at a time in the order they were written, over two processes, and other keys go on beside them", async () => {
        const { order, most, work } = recording()
        const writer = app()
        const numbers = Array.from({ length: 12 }, (_, n) => n)
        await store.manager.transaction(async (tx) => {
            for (const n of numbers) for (const key of ["a", "b", "c"]) await writer.outbox.write(tx, "orders", { key, n }, { correlationId: "proof", serialKey: key })
        })
        await Promise.all([app().works("orders", work).start(), app().works("orders", work).start()])
        await until("all are done", async () => (await openRows(store)) === 0, 60_000)
        assert.deepEqual([...order.entries()].sort(), [["a", numbers], ["b", numbers], ["c", numbers]])
        assert.equal(most(), 1)
    })

    void it("a job that was written first but committed last waits for the one that overtook it", async () => {
        const { order, most, work } = recording()
        const writer = app()
        const slow = await openTransaction(store)
        let overtook: string | undefined
        try {
            await writer.outbox.write(slow.manager, "orders", { key: "a", n: 1 }, { correlationId: "proof", serialKey: "a" })
            await writer.write("orders", { key: "a", n: 2 }, { serialKey: "a" })
            const rows = await waiting(10)
            assert.deepEqual(rows.map((row) => row.payload), [{ key: "a", n: 2 }])
            overtook = rows[0]?.id
            await callFunction(store.manager, store.schema, "queue_mark_sent", [[overtook], clock.now()])
            await slow.commitTransaction()
        } finally {
            await slow.release()
        }
        assert.deepEqual(await waiting(10), [], "the earlier row does not go out beside the later one")
        await callFunction(store.manager, store.schema, "queue_end", [overtook, 0, clock.now()])
        await app().works("orders", work).start()
        await until("the earlier one is done", async () => (await openRows(store)) === 0)
        assert.deepEqual([order.get("a"), most()], [[1], 1])
    })

    void it("two relays that look at once never hand out two jobs of one key", async () => {
        const writer = app()
        for (let round = 0; round < 25; round += 1) {
            const key = `k${String(round)}`
            const slow = await openTransaction(store)
            await writer.outbox.write(slow.manager, "orders", { key, n: 1 }, { correlationId: "proof", serialKey: key })
            await writer.write("orders", { key, n: 2 }, { serialKey: key })
            const hand = (): Promise<number> =>
                store.manager.transaction(async (tx) => {
                    const rows = await callFunction<{ readonly id: string }>(tx, store.schema, "queue_waiting", [10, clock.now(), 200])
                    await sleep(5)
                    await callFunction(tx, store.schema, "queue_mark_sent", [rows.map((row) => row.id), clock.now()])
                    return rows.length
                })
            const [first, , second] = await Promise.all([hand(), slow.commitTransaction(), sleep(2).then(hand)])
            await slow.release()
            assert.ok(first + second <= 1, `round ${key}: ${String(first)} and ${String(second)}`)
            await store.admin("update app_jobs.queue set ended_at = now(), sent_at = coalesce(sent_at, now())")
        }
    })

    void it("a parked job lets its key go on, and once resumed it runs alone, before the jobs of its key that still wait", async () => {
        const seen: number[] = []
        let parks = true
        let release = (): void => undefined
        const gate = new Promise<void>((resolve) => { release = resolve })
        const worker = await app()
            .works("orders", async ({ payload }) => {
                const n = Number(field(payload, "n"))
                seen.push(n)
                if (n === 1 && parks) return "park"
                if (n === 2) await gate
                return undefined
            })
            .start()
        for (const n of [1, 2, 3]) await worker.write("orders", { n }, { serialKey: "a" })
        await until("the second runs", () => seen.length === 2)
        parks = false
        const [parked] = await store.admin<{ readonly id: string }>("select id from app_jobs.jobs where status = 'failed_awaiting_fix'")
        const [resumed] = await callFunction<{ readonly by_relay: boolean }>(store.manager, store.schema, "job_resume", [parked?.id, null, false, clock.now(), 3, 60])
        assert.equal(resumed?.by_relay, true)
        await sleep(500)
        assert.deepEqual(seen, [1, 2], "the resumed job waits for the one that runs")
        release()
        await until("all are done", async () => (await openRows(store)) === 0)
        assert.deepEqual(seen, [1, 2, 1, 3])
    })

    void it("one workspace with thousands of jobs does not keep another waiting, neither in the outbox nor at the workers", async (t) => {
        const [busy, other] = [randomUUID(), randomUUID()]
        await store.admin(
            "insert into app_jobs.queue (queue, job, payload, created_at, correlation_id, not_before, workspace_id) select 'orders', 'orders', '{}', now(), 'proof', now(), $1 from generate_series(1, 5000)",
            [busy],
        )
        const writer = app()
        await writer.write("orders", {}, { workspaceId: other })
        await writer.write("orders", {})
        const started = Date.now()
        const first = await waiting(10)
        const lookMs = Date.now() - started
        const ids = await store.admin<{ readonly id: string }>("select id from app_jobs.queue where workspace_id is distinct from $1", [busy])
        assert.equal(first.length, 10)
        for (const { id } of ids) assert.ok(first.slice(0, 3).some((row) => row.id === id), "the first job of each goes before the second of any")
        assert.ok(lookMs < 1000, `a look at 5,000 waiting rows took ${String(lookMs)} ms`)

        let running = 0
        let most = 0
        const doneAt = new Map<string | null, number>()
        const work: ProofWork = async ({ workspaceId }) => {
            if (workspaceId === busy) most = Math.max(most, (running += 1))
            await sleep(workspaceId === busy ? 300 : 5)
            if (workspaceId === busy) running -= 1
            else doneAt.set(workspaceId, Date.now())
            return undefined
        }
        await app({ concurrency: 6 }).works("orders", work, 2).start()
        await until("the busy workspace fills its places", () => most === 2)
        await sleep(1500)
        const late = Date.now()
        await writer.write("orders", { late: true }, { workspaceId: other })
        doneAt.clear()
        await until("the job of the other workspace is done", () => doneAt.has(other), 20_000)
        const open = await openRows(store)
        t.diagnostic(`look at 5,000 rows: ${String(lookMs)} ms; the late job of the other workspace: ${String((doneAt.get(other) ?? 0) - late)} ms, with ${String(open)} jobs of the busy one still open`)
        assert.ok(open > 4000)
        assert.equal(most, 2)
    })
})
