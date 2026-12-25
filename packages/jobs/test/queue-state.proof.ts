import assert from "node:assert/strict"
import { after, before, it } from "node:test"
import { QueueStateReader } from "../src/queue/queue.state.ts"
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

const plan = async (sql: string): Promise<string> => JSON.stringify(await store.admin(`explain (format json) ${sql}`))

it("the role of the app reads what waits, what is set aside and when a schedule last ended well", async () => {
    const clock = new ProofClock()
    const reader = new QueueStateReader(store.manager, store.schema, clock)
    const clean = { id: "clean", queue: "tidy", everyMs: 60_000 } as const
    const app = new ProofApp(world, store, "state", clock, { schedulers: [{ ...clean, everyMs: 200 }] })
    app.works("mail", ({ payload }) => Promise.resolve(Reflect.get(payload, "bad") === true ? "park" : undefined)).works("tidy", () => Promise.resolve(undefined))
    await app.write("mail", { n: 1 })
    await app.write("mail", { bad: true })
    const [waiting] = (await reader.read(["mail", "idle"], [])).queues
    assert.ok(waiting)
    assert.equal(waiting.outboxPending, 2)
    assert.ok((waiting.outboxOldestSeconds ?? -1) >= 0 && (waiting.oldestWaitingSeconds ?? -1) >= 0)
    clock.pass(90_000)
    const [later, idle] = (await reader.read(["mail", "idle"], [])).queues
    assert.ok((later?.oldestWaitingSeconds ?? 0) >= 90, "it is measured by the clock of the app")
    assert.deepEqual(idle, { queue: "idle", parked: 0, outboxPending: 0 })
    await app.start()
    await until("one job is done and one set aside", async () => {
        const { queues, schedules } = await reader.read(["mail", "tidy"], [clean])
        const [mail] = queues
        return mail?.parked === 1 && mail.outboxPending === 0 && mail.oldestWaitingSeconds === undefined && schedules[0]?.lastSuccessAt instanceof Date
    })
    await app.stop()
})

it("a job that waits for its serial key is no fault of the relay, and the jobs of a workspace that is switched off are left out", async () => {
    const { schema } = store
    const app = new ProofApp(world, store, "state-order", new ProofClock())
    for (const n of [1, 2]) await app.write("orders", { n }, { serialKey: "a" })
    const read = async (): Promise<object | undefined> => (await new QueueStateReader(store.manager, schema, { now: () => new Date(Date.now() + 60_000) }).read(["orders"], [])).queues[0]
    await store.admin(`update ${schema}.queue set sent_at = now() where serial_key = 'a' and seq = (select min(seq) from ${schema}.queue where serial_key = 'a')`)
    const held = await read()
    assert.ok(held !== undefined && "oldestWaitingSeconds" in held && !("outboxOldestSeconds" in held))
    await store.admin(`update ${schema}.queue set ended_at = now() where sent_at is not null and serial_key = 'a'`)
    const free = await read()
    assert.ok(free !== undefined && "outboxOldestSeconds" in free)
    const off = "00000000-0000-4000-8000-0000000000ff"
    await store.admin(`update ${schema}.queue set workspace_id = '${off}' where ended_at is null and queue = 'orders'`)
    await store.admin(`create or replace function ${schema}.job_workspace_inert(p_workspace_id uuid) returns boolean language sql stable as $$ select p_workspace_id = '${off}' $$`)
    assert.deepEqual(await read(), { queue: "orders", parked: 0, outboxPending: 0 })
})

it("the reads go by an index, not through the table", async () => {
    const { schema } = store
    await store.admin(`insert into ${schema}.jobs (kind, job, job_key, status, fencing_token, payload, created_at, updated_at, finished_at)
        select 'mail', 'mail', 'done-' || n, 'done', 1, '{}', now(), now(), now() - n * interval '1 second' from generate_series(1, 60000) n`)
    await store.admin(`analyze ${schema}.jobs`)
    assert.doesNotMatch(await plan(`select kind, count(*) from ${schema}.jobs where status = 'failed_awaiting_fix' and kind = any(array['mail']) group by kind`), /Seq Scan/u)
    assert.doesNotMatch(await plan(`select kind, job, finished_at from ${schema}.jobs where status = 'done' order by finished_at desc limit 20000`), /Seq Scan/u)
    const started = performance.now()
    await new QueueStateReader(store.manager, schema, new ProofClock()).read(["mail"], [{ id: "clean", queue: "tidy", everyMs: 1 }])
    assert.ok(performance.now() - started < 1000)
})
