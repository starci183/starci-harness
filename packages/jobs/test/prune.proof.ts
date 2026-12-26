import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, before, beforeEach, describe, it } from "node:test"
import { callFunction } from "../src/database.ts"
import type { JobEffectDeclaration } from "../src/index.ts"
import { startWorld } from "./world.ts"
import type { ProofStore, ProofWorld } from "./world.ts"

const AT = new Date("2026-01-01T00:00:00.000Z")
const LATER = new Date("2026-02-01T00:00:00.000Z")
const POLICY = JSON.stringify({ days: {}, defaultDays: 30 })

void describe("the prune of finished jobs, on a real Postgres", () => {
    let world: ProofWorld
    let store: ProofStore

    const call = <Row extends object>(name: string, args: readonly unknown[]): Promise<readonly Row[]> => callFunction<Row>(store.manager, store.schema, name, args)
    /** A job a worker holds, with one act of each kind that is named, all with an answer or all without. */
    const held = async (settles: readonly JobEffectDeclaration["settle"][], answered = false, dedupeKey = `mail:${randomUUID()}`): Promise<{ readonly id: string; readonly token: number }> => {
        await call("queue_write", ["mail", "send", "{}", AT, "r", dedupeKey, AT, null, null, null, null])
        const [row] = await store.admin<{ readonly id: string }>(`select id from ${store.schema}.queue where dedupe_key = $1`, [dedupeKey])
        assert.ok(row !== undefined)
        const [claimed] = await call<{ readonly fencing_token: string }>("job_claim", ["mail", "send", row.id, "w", new Date(AT.getTime() + 60_000), "{}", AT, null, null, "r", false, null, null])
        for (const settle of settles) {
            await store.admin(`insert into ${store.schema}.job_effects (key, effect, settle, intent_at, settled_at) values ($1, 'smtp', $2, now(), $3)`, [`${row.id}:${settle}:1`, settle, answered ? AT : null])
        }
        return { id: row.id, token: Number(claimed?.fencing_token) }
    }
    /** The same, and its work is done. */
    const done = async (...job: Parameters<typeof held>): Promise<string> => {
        const { id, token } = await held(...job)
        await call("job_complete", [id, token, AT])
        await store.admin(`update ${store.schema}.queue set ended_at = $2 where id = $1`, [id, AT])
        return id
    }
    const left = async (table: "jobs" | "queue" | "job_effects"): Promise<readonly string[]> =>
        (await store.admin<{ readonly id: string }>(`select ${table === "job_effects" ? "split_part(key, ':', 1)" : "id::text"} as id from ${store.schema}.${table} order by 1`)).map(({ id }) => id)
    /** How many rows of the outbox, jobs and acts went. */
    const prune = async (now: Date): Promise<readonly number[]> => {
        const [counts] = await call<{ readonly queue_rows: string; readonly job_rows: string; readonly effect_rows: string }>("job_prune_by_kind", [now, 100, POLICY])
        return [counts?.queue_rows, counts?.job_rows, counts?.effect_rows].map(Number)
    }

    before(async () => { world = await startWorld() })
    after(async () => { await world.stop() })
    beforeEach(async () => { store = await world.store() })

    void it("an act without an answer keeps its finished job only when a person has to say what became of it", async () => {
        const [asked, both] = [await done(["person"]), await done(["repeatable", "person"])]
        await done(["repeatable"], false, "mail:order-1")
        await done(["confirm"])
        await done(["person"], true)
        assert.deepEqual(await prune(AT), [0, 0, 0], "nothing before its time")
        assert.deepEqual(await prune(LATER), [3, 3, 3])
        assert.deepEqual([await left("jobs"), await left("queue")], [[asked, both].sort(), [asked, both].sort()])
        assert.deepEqual(await left("job_effects"), [asked, both, both].sort(), "a job that stays keeps all its acts")
        const [again] = await call<{ readonly inserted: boolean }>("queue_write", ["mail", "send", "{}", LATER, "r", "mail:order-1", LATER, null, null, null, null])
        assert.equal(again?.inserted, true, "its once key is free again")
    })

    void it("a job that is not over keeps its acts, however old they are", async () => {
        const [parked, retrying] = [await held(["confirm"]), await held(["repeatable"])]
        await call("job_park", [parked.id, parked.token, "code", "broken", "b1", AT, 3])
        await call("job_fail", [retrying.id, retrying.token, "away", AT, AT])
        assert.deepEqual(await prune(LATER), [0, 0, 0])
        assert.deepEqual(await left("job_effects"), [parked.id, retrying.id].sort())
    })
})
