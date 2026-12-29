import assert from "node:assert/strict"
import { after, before, it } from "node:test"
import type { EntityManager } from "typeorm"
import { DEFAULT_HOST } from "../src/host.ts"
import { QueueStateReader } from "../src/queue/queue.state.ts"
import { UNWORKED_QUEUES } from "../src/queue/queue.policy.ts"
import { ProofApp, ProofClock } from "./queue-app.ts"
import { startWorld, until } from "./world.ts"
import type { ProofStore, ProofWorld } from "./world.ts"

let world: ProofWorld
let store: ProofStore

before(async () => {
    world = await startWorld()
    store = await world.store()
})
after(() => world.stop())

/** The plan of a statement for the role of the app, with the values the package gives it. */
const plan = async (sql: string, values: unknown[]): Promise<string> => JSON.stringify(await store.manager.query(`explain (format json) ${sql}`, values))

/** A reader in a process of its own beside those that work: it asks the real broker who does. */
const readerOf = (app: ProofApp, clock: ProofClock, of = store): QueueStateReader => new QueueStateReader(of.manager, of.schema, { clock, timer: DEFAULT_HOST.timer }, app.transport)

it("the role of the app reads what waits, what is set aside and when a schedule last ended well", async () => {
    const clock = new ProofClock()
    const clean = { id: "clean", queue: "tidy", everyMs: 60_000 } as const
    const app = new ProofApp(world, store, "state", clock, { schedulers: [{ ...clean, everyMs: 200 }] })
    app.works("mail", ({ payload }) => Promise.resolve(Reflect.get(payload, "bad") === true ? "park" : undefined)).works("tidy", () => Promise.resolve(undefined))
    const reader = readerOf(app, clock)
    await app.write("mail", { n: 1 })
    await app.write("mail", { bad: true })
    const [waiting] = (await reader.read(["mail", "idle"], [])).queues
    assert.ok(waiting)
    assert.equal(waiting.outboxPending, 2)
    assert.ok((waiting.outboxOldestSeconds ?? -1) >= 0 && (waiting.oldestWaitingSeconds ?? -1) >= 0)
    clock.pass(90_000)
    const [later, idle] = (await reader.read(["mail", "idle"], [])).queues
    assert.ok((later?.oldestWaitingSeconds ?? 0) >= 90, "it is measured by the clock of the app")
    assert.deepEqual(idle, { queue: "idle", parked: 0, putBack: 0, outboxPending: 0 })
    await app.start()
    await until("one job is done and one set aside", async () => {
        const { queues, schedules } = await reader.read(["mail", "tidy"], [clean])
        const [mail] = queues
        return mail?.parked === 1 && mail.outboxPending === 0 && mail.oldestWaitingSeconds === undefined && schedules[0]?.lastSuccessAt instanceof Date
    })
    await app.stop()
})

it("a job that waits for its serial key is no fault of the relay, and the jobs of a workspace that is switched off are left out", async (t) => {
    const { schema } = store
    const app = new ProofApp(world, store, "state-order", new ProofClock())
    t.after(() => app.stop())
    for (const n of [1, 2]) await app.write("orders", { n }, { serialKey: "a" })
    const later = new ProofClock()
    later.pass(60_000)
    const read = async (): Promise<object | undefined> => (await readerOf(app, later).read(["orders"], [])).queues[0]
    await store.admin(`update ${schema}.queue set sent_at = now() where serial_key = 'a' and seq = (select min(seq) from ${schema}.queue where serial_key = 'a')`)
    const held = await read()
    assert.ok(held !== undefined && "oldestWaitingSeconds" in held && !("outboxOldestSeconds" in held))
    await store.admin(`update ${schema}.queue set ended_at = now() where sent_at is not null and serial_key = 'a'`)
    const free = await read()
    assert.ok(free !== undefined && "outboxOldestSeconds" in free)
    const off = "00000000-0000-4000-8000-0000000000ff"
    await store.admin(`update ${schema}.queue set workspace_id = '${off}' where ended_at is null and queue = 'orders'`)
    await store.admin(`create or replace function ${schema}.job_workspace_inert(p_workspace_id uuid) returns boolean language sql stable as $$ select p_workspace_id = '${off}' $$`)
    assert.deepEqual(await read(), { queue: "orders", parked: 0, putBack: 0, outboxPending: 0 })
})

it("a parked and an unsent job of a queue no process works are counted once, by every process alike, and those of another process by that one alone", async (t) => {
    // a database of its own: every parked row of the others would be counted too
    const own = await world.store()
    const clock = new ProofClock()
    const parks = (): Promise<"park"> => Promise.resolve("park")
    const before = await new ProofApp(world, own, "state-nobody", clock).works("removed", parks).works("bills", parks).start()
    for (const queue of ["removed", "bills"]) await before.write(queue, { n: 1 })
    await until("both are set aside", async () => (await own.admin(`select 1 from ${own.schema}.jobs where status = 'failed_awaiting_fix' and kind in ('removed', 'bills')`)).length === 2)
    await before.stop()
    // the next build has no job of `removed` any more, and its two processes share the rest
    const mail = await new ProofApp(world, own, "state-nobody", clock, { skip: ["bills"] }).works("letters", () => Promise.resolve(undefined)).works("bills", parks).start()
    const bills = await new ProofApp(world, own, "state-nobody", clock, { only: ["bills"] }).works("bills", parks).start()
    const open = new Set([mail, bills])
    t.after(() => Promise.all([...open].map((app) => app.stop())))
    // a worker is known at the broker a moment after its process started
    await until("each process is known to the other", async () => (await mail.transport.isWorked("bills")) === true && !(await mail.transport.isWorked("removed")))
    await mail.write("removed", { n: 2 })
    clock.pass(400_000)
    const [first, second] = await Promise.all([readerOf(mail, clock, own).read(["letters"], []), readerOf(bills, clock, own).read(["bills"], [])])
    const [letters, nobodys] = first.queues
    assert.deepEqual(letters, { queue: "letters", parked: 0, putBack: 0, outboxPending: 0 })
    assert.equal(nobodys?.queue, UNWORKED_QUEUES)
    assert.equal(nobodys.parked, 1)
    assert.ok((nobodys.oldestWaitingSeconds ?? 0) >= 400, "handed to the broker, but nobody starts it")
    assert.equal(second.queues[0]?.parked, 1)
    assert.equal(second.queues[1]?.parked, 1, "the other process says the same, so that the greater of the two is the number")
    open.delete(bills)
    await bills.stop()
    // now every process skips `bills`
    await until("the parked job of `bills` is counted too", async () => (await readerOf(mail, clock, own).read(["letters"], [])).queues[1]?.parked === 2)
})

it("the reads go by an index, not through the table", async () => {
    const { schema } = store
    await store.admin(`insert into ${schema}.jobs (kind, job, job_key, status, fencing_token, payload, created_at, updated_at, finished_at)
        select 'mail', 'mail', 'done-' || n, 'done', 1, '{}', now(), now(), now() - n * interval '1 second' from generate_series(1, 60000) n`)
    await store.admin(`insert into ${schema}.queue (queue, job, payload, created_at, sent_at, ended_at, not_before, correlation_id, workspace_id)
        select 'mail', 'mail', '{}', now(), now(), case when n > 50 then now() end, now(), 'proof', gen_random_uuid() from generate_series(1, 60000) n`)
    await store.admin(`analyze ${schema}.jobs`)
    await store.admin(`analyze ${schema}.queue`)
    const asked: { readonly sql: string; readonly values: unknown[] }[] = []
    const manager = { query: (sql: string, values: unknown[]): Promise<unknown> => {
        asked.push({ sql, values })
        return store.manager.query(sql, values)
    } } as unknown as EntityManager
    const started = performance.now()
    await new QueueStateReader(manager, schema, DEFAULT_HOST, { isWorked: () => Promise.resolve(false) }).read(["mail"], [{ id: "clean", queue: "tidy", everyMs: 1 }])
    const took = performance.now() - started
    assert.equal(asked.length, 3)
    for (const { sql, values } of asked) assert.doesNotMatch(await plan(sql, values), /"Node Type":"Seq Scan"/u, sql)
    // the plans above judge the indexes; the time only refuses a read that hangs: alone the three take some 10 to 300 ms, and on a loaded computer more than a second
    assert.ok(took < 10_000, `the three reads took ${String(Math.round(took))} ms`)
})
