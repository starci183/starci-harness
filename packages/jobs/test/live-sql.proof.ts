import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, before, beforeEach, describe, it } from "node:test"
import type { EntityManager } from "typeorm"
import { callFunction } from "../src/database.ts"
import { migrationFor, startWorld } from "./world.ts"
import type { ProofStore, ProofWorld } from "./world.ts"

/** What the database says of a job somebody may follow. */
interface Live {
    readonly jobId: string
    readonly state: string
    readonly rev: number
    readonly resumeCount: number
    readonly progress: object | null
    readonly nextTryAt: string | null
}
interface Answer {
    readonly live: Live | null
}
interface ClaimAnswer extends Answer {
    readonly outcome: string
    readonly id: string | null
    readonly fencing_token: string | null
}

const AT = new Date("2026-01-01T00:00:00.000Z")
const inSeconds = (seconds: number): Date => new Date(AT.getTime() + seconds * 1000)
const ANNA = "anna"

void describe("where a job stands, as each function answers it, on a real Postgres", () => {
    let world: ProofWorld
    let store: ProofStore

    const call = <Row extends object>(name: string, args: readonly unknown[], manager: EntityManager = store.manager): Promise<readonly Row[]> => callFunction<Row>(manager, store.schema, name, args)
    const write = async (more: { readonly dedupeKey?: string; readonly notBefore?: Date; readonly topic?: readonly [string, string] | null; readonly queue?: string } = {}): Promise<{ readonly inserted: boolean; readonly live: Live | null; readonly id: string }> => {
        const { dedupeKey = `mail:${randomUUID()}`, notBefore = AT, topic = [ANNA, "order-1"], queue = "mail" } = more
        const [row] = await call<{ readonly inserted: boolean; readonly live: Live | null }>("queue_write", [queue, "send", JSON.stringify({ secret: "text" }), AT, "req-1", dedupeKey, notBefore, null, null, ...(topic ?? [null, null])])
        const [written] = await store.admin<{ readonly id: string }>(`select id from ${store.schema}.queue where dedupe_key = $1`, [dedupeKey])
        assert.ok(row !== undefined && written !== undefined)
        return { ...row, id: written.id }
    }
    const claim = async (key: string, now: Date, topic: readonly [string | null, string | null] = [null, null]): Promise<ClaimAnswer> => {
        const [row] = await call<ClaimAnswer>("job_claim", ["mail", "send", key, "w", new Date(now.getTime() + 60_000), "{}", now, null, null, "req-1", false, ...topic])
        assert.ok(row !== undefined)
        return row
    }
    const one = async (name: string, args: readonly unknown[]): Promise<Live> => {
        const [row] = await call<Answer>(name, args)
        assert.ok(row?.live, `${name} answers how the job stands`)
        return row.live
    }
    const followed = async (principal: string, roots: readonly string[], limit = 100): Promise<readonly Live[]> => (await call<{ readonly live: Live }>("job_live_for", [principal, roots, limit])).map(({ live }) => live)
    const resume = (id: string): Promise<Live> => one("job_resume", [id, null, false, AT, 3, 300])

    before(async () => { world = await startWorld() })
    after(async () => { await world.stop() })
    beforeEach(async () => { store = await world.store() })

    void it("a whole life: one id, a higher number at each change, and the read says what the change said", async () => {
        const lives: Live[] = []
        const seen = async (live: Live): Promise<void> => {
            lives.push(live)
            assert.deepEqual(await followed(ANNA, ["order-1"]), [live])
        }
        const written = await write()
        assert.ok(written.live)
        await seen(written.live)
        const claimed = async (at: Date): Promise<number> => {
            const answer = await claim(written.id, at)
            assert.equal(answer.outcome, "claimed")
            assert.equal(answer.id, written.id)
            assert.ok(answer.live)
            await seen(answer.live)
            return Number(answer.fencing_token)
        }
        let token = await claimed(AT)
        await seen(await one("job_progress", [written.id, token, JSON.stringify({ done: 1, total: 2, labelKey: "mail.half" }), AT]))
        await seen(await one("job_fail", [written.id, token, "Error: secret text", AT, inSeconds(30)]))
        await claimed(inSeconds(30))
        // its lease runs out and another worker takes it
        token = await claimed(inSeconds(200))
        await seen(await one("job_park", [written.id, token, "transient", "secret text", "b1", AT, 3]))
        await seen(await resume(written.id))
        token = await claimed(inSeconds(300))
        await seen(await one("job_complete", [written.id, token, AT]))
        assert.deepEqual(lives.map(({ state }) => state), ["queued", "running", "running", "retrying", "running", "running", "parked", "queued", "running", "done"])
        assert.deepEqual(lives.map(({ rev }) => rev), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
        assert.deepEqual([...new Set(lives.map(({ jobId }) => jobId))], [written.id])
        assert.deepEqual(lives.map(({ nextTryAt }) => nextTryAt).filter((at) => at !== null).map((at) => new Date(at)), [inSeconds(30)])
        assert.deepEqual(lives.map(({ resumeCount }) => resumeCount), [0, 0, 0, 0, 0, 0, 0, 1, 1, 1])
        // the runner's own end of a job that `finish` ended already is no second change
        assert.deepEqual(await call("job_complete", [written.id, token, AT]), [{ id: written.id, live: null }])
        assert.deepEqual(Object.keys(lives[0] ?? {}).sort(), ["job", "jobId", "nextTryAt", "principalId", "progress", "queue", "resumeCount", "rev", "root", "state"])
        assert.doesNotMatch(JSON.stringify(lives), /secret/u)
    })

    void it("a job a restore closed, with and without a start, and the resume of each", async () => {
        const [fresh, started] = [await write(), await write()]
        await claim(started.id, AT)
        await store.admin(`update ${store.schema}.queue set sent_at = $1`, [AT])
        const closed = await call<Answer & { readonly id: string }>("queue_close_sent", [AT])
        const of = (id: string): Live | null | undefined => closed.find((row) => row.id === id)?.live
        assert.deepEqual([of(fresh.id)?.state, of(fresh.id)?.rev], ["closed", 1])
        assert.deepEqual([of(started.id)?.state, of(started.id)?.rev], ["closed", 2])
        assert.deepEqual(new Set(await followed(ANNA, ["order-1"])), new Set(closed.map(({ live }) => live)))
        const again = [await resume(fresh.id), await resume(started.id)]
        assert.deepEqual(again.map(({ state, rev }) => [state, rev]), [["queued", 2], ["queued", 3]])
        assert.deepEqual(new Set(await followed(ANNA, ["order-1"])), new Set(again))
        // handed back and closed once more before it started: not parked, for nobody has to do anything about its failure
        await call("queue_close_sent", [AT])
        assert.deepEqual((await followed(ANNA, ["order-1"])).map(({ state }) => state), ["closed", "closed"])
    })

    void it("a job written for later says when, and the reads say progress and the next try too", async () => {
        const later = await write({ dedupeKey: "mail:later", notBefore: inSeconds(3600) })
        assert.deepEqual(new Date(later.live?.nextTryAt ?? 0), inSeconds(3600))
        const read = async (): Promise<readonly unknown[]> => {
            const reads = await Promise.all([
                call<object>("job_state", ["mail:later"]), call<object>("job_state_by_id", [later.id]), call<object>("jobs_state_for", ["mail", "secret", "text", true]),
            ])
            const picked = reads.map(([row]) => row as { readonly state: string; readonly progress: unknown; readonly next_try_at: Date | null })
            const [first, ...others] = picked.map(({ state, progress, next_try_at }) => [state, progress, next_try_at])
            for (const other of others) assert.deepEqual(other, first)
            return first ?? []
        }
        assert.deepEqual(await read(), ["queued", null, inSeconds(3600)])
        const token = Number((await claim(later.id, inSeconds(3600))).fencing_token)
        await call("job_progress", [later.id, token, JSON.stringify({ done: 1, total: 3, labelKey: "k" }), AT])
        await call("job_fail", [later.id, token, "x", AT, inSeconds(4000)])
        assert.deepEqual(await read(), ["retrying", { done: 1, total: 3, labelKey: "k" }, inSeconds(4000)])
        await claim(later.id, inSeconds(4000))
        assert.deepEqual(await read(), ["running", { done: 1, total: 3, labelKey: "k" }, null])
        await call("job_park", [later.id, token + 1, "code", "x", "b1", AT, 3])
        await resume(later.id)
        assert.deepEqual((await read()).slice(0, 1), ["queued"])
    })

    void it("a job without a principal says nothing, whatever happens to it; a once key that is taken neither", async () => {
        const quiet = await write({ topic: null })
        const { live, fencing_token: token } = await claim(quiet.id, AT)
        const answers = [quiet.live, live]
        for (const [name, args] of [["job_progress", ["{}", AT]], ["job_fail", ["x", AT, null]]] as const) answers.push((await call<Answer>(name, [quiet.id, token, ...args]))[0]?.live ?? null)
        const tick = await claim("repeat-1", AT, [ANNA, "order-1"])
        assert.equal(tick.outcome, "claimed")
        assert.deepEqual([...answers, tick.live], [null, null, null, null, null])
        await write({ dedupeKey: "mail:once" })
        const [refused] = await call<object>("queue_write", ["mail", "send", "{}", AT, "req-1", "mail:once", AT, null, null, ANNA, "order-9"])
        assert.deepEqual(refused, { inserted: false, live: null })
        assert.deepEqual(await followed(ANNA, ["order-9"]), [])
    })

    void it("the claim names who may follow only where the row does not say it", async () => {
        const [silent, named, half] = [await write({ topic: null }), await write(), await write({ topic: null })]
        assert.equal((await claim(silent.id, AT, [ANNA, "order-2"])).live?.state, "running")
        assert.deepEqual((await followed(ANNA, ["order-2"])).map(({ jobId }) => jobId), [silent.id])
        await claim(named.id, AT, ["bert", "order-3"])
        await claim(half.id, AT, [ANNA, null])
        assert.deepEqual(await followed("bert", ["order-3"]), [])
        assert.deepEqual((await followed(ANNA, ["order-1"])).map(({ jobId }) => jobId), [named.id])
        await assert.rejects(call("queue_write", ["mail", "send", "{}", AT, "req-1", null, AT, null, null, ANNA, null]), /queue_topic_check/u)
    })

    void it("a principal reads its own chains only, the open jobs first, by the index", async () => {
        const mine = [await write({ topic: [ANNA, "a"] }), await write({ topic: [ANNA, "b"] }), await write({ topic: [ANNA, "a"] })]
        await write({ topic: ["bert", "a"] })
        await write({ topic: [ANNA, "c"] })
        const [first, second, third] = mine.map(({ id }) => id)
        assert.ok(first !== undefined && second !== undefined && third !== undefined)
        await call("job_complete", [third, Number((await claim(third, AT)).fencing_token), AT])
        assert.deepEqual((await followed(ANNA, ["a", "b"])).map(({ jobId }) => jobId), [second, first, third])
        assert.deepEqual((await followed(ANNA, ["a", "b"], 1)).map(({ jobId }) => jobId), [second])
        await store.admin(`insert into ${store.schema}.queue (queue, job, payload, created_at, correlation_id, not_before, principal_id, chain_root) select 'mail', 'send', '{}', now(), 'r', now(), 'p' || n, 'a' from generate_series(1, 5000) as n`)
        await store.admin(`analyze ${store.schema}.queue`)
        const plan = JSON.stringify(await store.admin(`explain select 1 from ${store.schema}.queue as q where q.principal_id = 'anna' and q.chain_root = any('{a,b}'::varchar[])`))
        assert.match(plan, /queue_topic_idx/u)
    })

    void it("one job is found by the id of its row and by the id a job of before has, each by an index", async () => {
        const [byRow, before, plain] = [await write(), await write(), randomUUID()]
        await claim(byRow.id, AT)
        await claim(before.id, AT)
        const own = randomUUID()
        await store.admin(`update ${store.schema}.jobs set id = '${own}' where job_key = '${before.id}'`)
        // a key that is no id: the jobs of an app that wrote its rows itself
        await store.admin(`insert into ${store.schema}.jobs (id, kind, job, job_key, status, fencing_token, payload, created_at, updated_at) values ('${plain}', 'mail', 'send', 'by-hand', 'done', 1, '{}', now(), now())`)
        const found = async (id: string): Promise<readonly string[]> => (await call<{ readonly job_id: string }>("job_state_by_id", [id])).map(({ job_id: jobId }) => jobId)
        assert.deepEqual([await found(byRow.id), await found(own), await found(before.id), await found(plain), await found(randomUUID())], [[byRow.id], [own], [own], [], []])
        await store.admin(`insert into ${store.schema}.queue (queue, job, payload, created_at, correlation_id, not_before) select 'mail', 'send', '{}', now(), 'r', now() from generate_series(1, 5000)`)
        await store.admin(`insert into ${store.schema}.jobs (id, kind, job, job_key, status, fencing_token, payload, created_at, updated_at) select gen_random_uuid(), 'mail', 'send', q.id::text, 'done', 1, '{}', now(), now() from ${store.schema}.queue as q on conflict do nothing`)
        await store.admin(`analyze ${store.schema}.queue`)
        await store.admin(`analyze ${store.schema}.jobs`)
        // the planner opens the function, so this is the plan of its own text
        const plan = JSON.stringify(await store.admin(`explain select * from ${store.schema}.job_state_by_id('${own}')`))
        assert.match(plan, /queue_pkey/u)
        assert.match(plan, /jobs_pkey/u)
        assert.doesNotMatch(plan, /Seq Scan|Function Scan/u)
    })

    void it("a call with the nine parameters of before still writes, and the job is one nobody follows", async () => {
        const [row] = await call<object>("queue_write", ["mail", "send", "{}", AT, "req-1", "mail:nine", AT, null, null])
        assert.deepEqual(row, { inserted: true, live: null })
    })

    const race = async (): Promise<{ readonly outcomes: readonly string[]; readonly errors: readonly string[] }> => {
        const outcomes: string[] = []
        const errors: string[] = []
        // The connections of the store, each at its own claim: ten pairs at a time.
        for (let round = 0; round < 60; round += 1) {
            const keys = (await Promise.all(Array.from({ length: 5 }, () => write()))).map(({ id }) => id)
            const answers = await Promise.allSettled(keys.flatMap((key) => [claim(key, AT), claim(key, AT)]))
            for (let at = 0; at < answers.length; at += 2) {
                const pair = answers.slice(at, at + 2).map((answer) => (answer.status === "fulfilled" ? answer.value.outcome : "error"))
                outcomes.push(pair.sort().join("+"))
            }
            for (const answer of answers) if (answer.status === "rejected") errors.push(String(answer.reason))
        }
        return { outcomes, errors }
    }

    void it("two first claims of one job at the same instant: one has it, the other finds it held, 300 times", async () => {
        const { outcomes, errors } = await race()
        assert.deepEqual(errors, [])
        assert.deepEqual([outcomes.length, [...new Set(outcomes)]], [300, ["claimed+held"]])
    })

    void it("the twin: an insert that names one of the two indexes does fail at times, and the case above sees it", async () => {
        const [functions = ""] = /^create or replace function \S+\.job_claim\([\s\S]*?^\$\$;$/mu.exec(await migrationFor("0001_jobs.sql", store.schema, "jobs_app")) ?? []
        const named = functions.replace("on conflict do nothing", "on conflict (job_key) do nothing")
        assert.notEqual(named, functions)
        await store.admin(named)
        const { errors } = await race()
        assert.ok(errors.length > 0, "no claim failed: the case above proves nothing")
        assert.match(errors[0] ?? "", /jobs_pkey/u)
    })
})
