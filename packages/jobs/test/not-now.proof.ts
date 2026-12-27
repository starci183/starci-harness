import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, afterEach, before, beforeEach, describe, it } from "node:test"
import { actOf, JobNotNow, JOBS_ERROR_CODES, JobsError, notMade, outsideCall } from "../src/index.ts"
import type { ClaimedJob, GuardedWrite, JobsQueueState, JobStateRow } from "../src/index.ts"
import { DEFAULT_HOST } from "../src/host.ts"
import { LET_GO_TOKENS_MAX } from "../src/jobs/jobs.claims.ts"
import { JOB_LADDERS } from "../src/jobs/jobs.ladders.ts"
import { QueueStateReader } from "../src/queue/queue.state.ts"
import { definitionOf } from "./jobs-declarations.ts"
import { jobRows, JobsApp } from "./jobs-app.ts"
import type { JobsAppInput } from "./jobs-app.ts"
import { ProofClock } from "./queue-app.ts"
import { startWorld, until, waited } from "./world.ts"
import type { ProofStore, ProofWorld } from "./world.ts"

const full = (afterMs = 1000): JobNotNow => new JobNotNow({ afterMs, reason: "every place is taken" })
const SEND = definitionOf("mail", { effects: [{ name: "send", settle: "person" }] })

void describe("a job that finds no place before it did anything, on a real Postgres and Redis", () => {
    let world: ProofWorld
    let store: ProofStore
    let clock: ProofClock
    let prefix: string
    const apps: JobsApp[] = []

    const app = (settings: Partial<JobsAppInput> = {}): JobsApp => {
        const made = new JobsApp({ manager: store.manager, schema: store.schema, redis: world.redis, prefix, clock, ...settings })
        apps.push(made)
        return made
    }
    /** An app whose worker takes nothing by itself: the proof claims. */
    const byHand = (settings: Partial<JobsAppInput> = {}): Promise<JobsApp> => app({ queues: { only: ["none"] }, ...settings }).start()
    const row = async (queue = "mail") => (await jobRows(store, queue))[0]
    const isDone = (queue = "mail"): Promise<void> => until("the job is done", async () => (await row(queue))?.status === "done", 60_000)
    const stateOf = async (by: JobsApp, queue = "mail"): Promise<JobStateRow | null> => {
        const [found] = await store.admin<{ readonly id: string }>(`select id from ${store.schema}.queue where queue = $1 order by seq limit 1`, [queue])
        return by.states.byJobId(found?.id ?? randomUUID())
    }
    const claimOf = async (by: JobsApp, queue = "mail"): Promise<ClaimedJob> => {
        const [found] = await store.admin<{ readonly id: string }>(`select id from ${store.schema}.queue where queue = $1 order by seq limit 1`, [queue])
        const answer = await by.claims.claim({ kind: queue, job: queue, jobKey: found?.id ?? "", workspaceId: null, workspaceLimit: null, personOnly: false, correlationId: "proof", payload: {} })
        return answer.state === "claimed" ? answer.job : assert.fail(`not claimed: ${answer.state}`)
    }
    const writeOf = (job: ClaimedJob): GuardedWrite => ({ jobId: job.jobId, expectedFencingToken: job.fencingToken })
    const putBack = (by: JobsApp, job: ClaimedJob): Promise<Date> => by.claims.putBack({ ...writeOf(job), reason: "every place is taken", nextTryAt: clock.now() })
    /** What the app measures of the queue. */
    const measured = async (queue = "mail"): Promise<JobsQueueState | undefined> => (await new QueueStateReader(store.manager, store.schema, { clock, timer: DEFAULT_HOST.timer }, { isWorked: () => Promise.resolve(true) }).read([queue], [])).queues[0]

    before(async () => { world = await startWorld() }, { timeout: 180_000 })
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

    for (const road of ["the outbox", "a schedule"] as const) {
        void it(`from ${road}: full three times, then done, is one try, and the step it recorded stays`, async () => {
            const attempts: number[] = []
            const steps: (string | null)[] = []
            const at: number[] = []
            const worker = app(road === "a schedule" ? { queues: { schedulers: [{ queue: "mail", id: "mail", everyMs: 3_600_000 }] } } : {})
            await worker.runs(definitionOf("mail"), async (job) => {
                attempts.push(job.attempt)
                steps.push(job.currentStep)
                at.push(Date.now())
                if (job.currentStep === null) await worker.claims.advance({ ...writeOf(job), step: "read" })
                if (attempts.length <= 3) throw full()
            }).start()
            if (road === "the outbox") await worker.write("mail", {})
            await isDone()
            assert.deepEqual([attempts, steps], [[1, 1, 1, 1], [null, "read", "read", "read"]])
            assert.deepEqual([(await row())?.starts, (await row())?.token, worker.alerts], [1, 4, []])
            waited(at, [1000, 1000, 1000])
        })
    }

    void it("an act that was begun before is a failure that counts, and is not made twice; the start after it waits freely again", async () => {
        const asked: string[] = []
        const attempts: number[] = []
        const errors: (string | null | undefined)[] = []
        const worker = app()
        await worker.runs(SEND, async (job) => {
            attempts.push(job.attempt)
            errors.push((await row())?.error)
            await actOf(worker.claims, worker.effects, job, "send", SEND, "send")("1", (key) => outsideCall(() => { asked.push(key); return Promise.resolve("sent") }))
            if (attempts.length <= 3) throw full()
        }).start()
        await worker.write("mail", {})
        await until("the first start has failed", async () => (await row())?.status === "failed", 20_000)
        const failed = await row()
        assert.equal(failed?.starts, 1, "it counts")
        assert.match(failed.error ?? "", /^JOBS_NOT_NOW_REFUSED: the work asked to wait \(every place is taken\) after this start had begun the outside act \S+:send:1, so the start counts$/u)
        assert.equal((await stateOf(worker))?.putBack, undefined, "it waits after a failure")
        await isDone()
        assert.deepEqual([attempts, asked.length, (await row())?.starts], [[1, 2, 2, 2], 1, 2])
        assert.deepEqual(errors, [null, null, null, null])
    })

    void it("an act that says it was refused for want of room was not begun: no try is spent, and it is made once there is room", async () => {
        const asked: string[] = []
        const at: number[] = []
        const worker = app()
        await worker.runs(SEND, async (job) => {
            await actOf(worker.claims, worker.effects, job, "send", SEND, "send")("1", (key) => outsideCall(() => {
                asked.push(key)
                at.push(Date.now())
                return asked.length <= 2 ? Promise.reject(notMade(full())) : Promise.resolve("sent")
            }))
        }).start()
        await worker.write("mail", {})
        await isDone()
        assert.deepEqual([asked.length, new Set(asked).size, (await row())?.starts, worker.alerts], [3, 1, 1, []])
        waited(at, [1000, 1000])
    })

    void it("a worker that lost the job gives no try back", async () => {
        const worker = await byHand({ worker: { leaseMs: 1000 } })
        await worker.write("mail", {})
        const first = await claimOf(worker)
        clock.pass(5000)
        const second = await claimOf(worker)
        assert.equal(second.attempt, 2)
        await assert.rejects(putBack(worker, first), (cause: unknown) => cause instanceof JobsError && cause.code === JOBS_ERROR_CODES.FencedOut)
        const held = await row()
        assert.deepEqual([held?.status, held?.starts, held?.token], ["running", 2, 2])
        await putBack(worker, second)
        assert.equal((await row())?.starts, 1, "the one who holds it does, once")
        await assert.rejects(putBack(worker, second), JobsError)
        assert.equal((await row())?.starts, 1)
    })

    void it("a job that is put back on and on says since when and why, and is measured; a failure between begins the count again", async () => {
        const worker = await byHand()
        await worker.write("mail", {})
        const since = await putBack(worker, await claimOf(worker))
        for (let start = 0; start < 3; start += 1) {
            clock.pass(1_200_000)
            assert.deepEqual(await putBack(worker, await claimOf(worker)), since)
        }
        const waiting = await stateOf(worker)
        assert.deepEqual([waiting?.state, waiting?.putBack], ["retrying", { since, reason: "every place is taken" }])
        const [byField] = await worker.states.byPayload("mail", "none", "none", true)
        assert.equal(byField, undefined)
        const long = await measured()
        assert.equal(long?.putBack, 1)
        assert.ok((long.putBackOldestSeconds ?? 0) >= 3600, "an alert goes by this number")

        const failing = await claimOf(worker)
        assert.equal((await stateOf(worker))?.putBack, undefined, "it has a place now, as far as anyone knows")
        await worker.claims.fail({ ...writeOf(failing), reason: "away", nextTryAt: clock.now() })
        assert.deepEqual([(await stateOf(worker))?.putBack, (await measured())?.putBack, (await measured())?.putBackOldestSeconds], [undefined, 0, undefined])
        clock.pass(60_000)
        const again = await putBack(worker, await claimOf(worker))
        assert.ok(again.getTime() - since.getTime() >= 3_660_000)
        assert.equal((await row())?.starts, 1, "the failure stays counted")
    })

    void it("the jobs of a workspace that is switched off, and those a restore closed, are in no number", async () => {
        const worker = await byHand()
        const off = "00000000-0000-4000-8000-0000000000ff"
        await worker.write("mail", {})
        await worker.write("bills", {})
        for (const queue of ["mail", "bills"]) await putBack(worker, await claimOf(worker, queue))
        assert.deepEqual([(await measured())?.putBack, (await measured("bills"))?.putBack], [1, 1])
        await store.admin(`update ${store.schema}.jobs set workspace_id = '${off}' where kind = 'mail'`)
        await store.admin(`create or replace function ${store.schema}.job_workspace_inert(p_workspace_id uuid) returns boolean language sql stable as $$ select p_workspace_id = '${off}' $$`)
        await store.admin(`update ${store.schema}.queue set ended_at = now() where queue = 'bills'`)
        assert.deepEqual([(await measured())?.putBack, (await measured("bills"))?.putBack], [0, 0])
        assert.deepEqual([(await stateOf(worker, "bills"))?.state, (await stateOf(worker, "bills"))?.putBack], ["closed", undefined])
    })

    void it("however often a job is put back, a stop still gives its start back and its ladder is whole", async () => {
        const worker = await byHand({ worker: { leaseMs: 1 } })
        await worker.write("mail", {})
        for (let start = 0; start < LET_GO_TOKENS_MAX + 5; start += 1) await putBack(worker, await claimOf(worker))
        await worker.claims.letGo(writeOf(await claimOf(worker)))
        assert.equal((await row())?.starts, 0)
        await worker.stop()
        const attempts: number[] = []
        const at: number[] = []
        const next = app()
        await next.runs(definitionOf("mail"), (job) => { attempts.push(job.attempt); at.push(Date.now()); return Promise.reject(Object.assign(new Error("away"), { code: "ECONNRESET" })) }).start()
        await until("the job is set aside", async () => (await row())?.status === "failed_awaiting_fix", 90_000)
        assert.deepEqual(attempts, Array.from({ length: JOB_LADDERS.background.starts }, (_value, index) => index + 1))
        waited(at, JOB_LADDERS.background.pausesSeconds.map((seconds) => seconds * 1000))
    })

    void it("a job that is put back keeps its place among those of its serial key", async () => {
        const ran: unknown[] = []
        const worker = app()
        await worker.runs(definitionOf("mail", { onceKey: () => `mail:${randomUUID()}` }), (job) => {
            ran.push(Reflect.get(job.payload, "n"))
            return ran.length <= 2 ? Promise.reject(full()) : Promise.resolve()
        }).start()
        for (const n of [1, 2]) await worker.write("mail", { n }, { serialKey: "a" })
        await until("both are done", async () => (await jobRows(store, "mail")).filter(({ status }) => status === "done").length === 2, 60_000)
        assert.deepEqual(ran, [1, 1, 1, 2])
    })
})
