import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, before, describe, it } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import type { JobsWorkerOptions } from "../src/index.ts"
import { definitionOf } from "./jobs-declarations.ts"
import { JobsApp } from "./jobs-app.ts"
import { startWorld, until } from "./world.ts"
import type { ProofStore, ProofWorld } from "./world.ts"

/** The relay as an app gets it from the pattern. */
const AS_SHIPPED = { intervalMs: 200, batch: 200 }

const write = (store: ProofStore, queue: string, count: number): Promise<unknown> =>
    store.admin(
        `insert into ${store.schema}.queue (queue, job, payload, created_at, correlation_id, not_before) select $1, $1, '{}', now(), 'proof', now() from generate_series(1, $2::int)`,
        [queue, count],
    )

void describe("how fast the outbox is handed over, on a real Postgres and Redis", () => {
    let world: ProofWorld
    const appOf = (store: ProofStore, relay: JobsWorkerOptions["relay"], queues: Partial<JobsWorkerOptions["queues"]> = {}): JobsApp =>
        new JobsApp({ manager: store.manager, schema: store.schema, redis: world.redis, prefix: `proof-${randomUUID()}`, relay, queues })

    before(async () => { world = await startWorld() }, { timeout: 180_000 })
    after(async () => { await world.stop() })

    void it("a job that is written while others come in, ten a second, starts in the time of one look after its commit", async (context) => {
        const slow: string[] = []
        for (const relay of [{ intervalMs: 50, batch: 50 }, AS_SHIPPED]) {
            const store = await world.store()
            const committed: number[] = []
            const started: number[] = []
            const app = appOf(store, relay, { concurrency: 50 }).runs(definitionOf("one"), ({ payload }) => {
                if ("n" in payload) started[Number(payload.n)] = Date.now()
                return Promise.resolve()
            })
            await app.start()
            for (let n = 0; n < 100; n += 1) {
                await app.write("one", { n })
                committed.push(Date.now())
                await sleep(95)
            }
            await until("all have started", () => started.filter((at) => at > 0).length === 100)
            await app.stop()
            const waits = committed.map((at, n) => (started[n] ?? Infinity) - at).sort((one, other) => one - other)
            const [median = Infinity, late = Infinity, worst = Infinity] = [waits[49], waits[94], waits[99]]
            const told = `a look every ${String(relay.intervalMs)} ms: from the commit to the start median ${String(median)} ms, p95 ${String(late)} ms, worst ${String(worst)} ms`
            context.diagnostic(told)
            // the worst one stays under the second that Redis takes to write its file: no job waits for that
            if (late >= relay.intervalMs + 150 || worst >= 1000) slow.push(told)
        }
        assert.deepEqual(slow, [])
    })

    void it("five thousand waiting rows are handed over at more than five hundred a second", async (context) => {
        for (const batch of [50, 200, 1000]) {
            const store = await world.store()
            const app = await appOf(store, { ...AS_SHIPPED, batch }).start()
            const from = Date.now()
            await write(store, "nobody", 5000)
            await until("all are handed over", async () => {
                const [row] = await store.admin<{ readonly left: number }>(`select count(*)::int as left from ${store.schema}.queue where sent_at is null`)
                return row?.left === 0
            }, 150_000)
            const rate = 5_000_000 / (Date.now() - from)
            await app.stop()
            context.diagnostic(`batch ${String(batch)}: ${rate.toFixed(0)} rows a second`)
            if (batch >= AS_SHIPPED.batch) assert.ok(rate > 500, `batch ${String(batch)}: ${rate.toFixed(0)} a second`)
        }
    })
})
