import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, afterEach, before, beforeEach, describe, it } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { JobNotNow, QUEUE_LOG_EVENTS } from "../src/index.ts"
import type { ClaimedJob, GuardedWrite, ParkedJob } from "../src/index.ts"
import { definitionOf } from "./jobs-declarations.ts"
import { jobRows, JobsApp } from "./jobs-app.ts"
import type { JobsAppInput } from "./jobs-app.ts"
import { ProofClock } from "./queue-app.ts"
import { startWorld, until } from "./world.ts"
import type { ProofStore, ProofWorld } from "./world.ts"

const QUEUE = "mail"
const DAY = 86_400_000
/** Long enough for the relay to ask for an open row again, on the clock of the proof. */
const FOLLOWED = 130_000
const MAIL = definitionOf(QUEUE, { progress: { topic: () => ({ principalId: "anna", root: "order-1" }) } })

const writeOf = (job: ClaimedJob): GuardedWrite => ({ jobId: job.jobId, expectedFencingToken: job.fencingToken })

void describe("since when a job stands, and when it is due, on a real Postgres and Redis", () => {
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
    /** The proof drives claims and sweeps. A worker starts the sweep scheduler even with no application queues. */
    const byHand = async (): Promise<JobsApp> => {
        const made = await app().start("client")
        await made.write(QUEUE, {})
        return made
    }
    const idOf = async (): Promise<string> => (await store.admin<{ readonly id: string }>(`select id from ${store.schema}.queue where queue = $1`, [QUEUE]))[0]?.id ?? ""
    const claimOf = async (by: JobsApp): Promise<ClaimedJob> => {
        const answer = await by.claims.claim({ kind: QUEUE, job: QUEUE, jobKey: await idOf(), workspaceId: null, workspaceLimit: null, personOnly: false, correlationId: "proof", payload: {} })
        return answer.state === "claimed" ? answer.job : assert.fail(`not claimed: ${answer.state}`)
    }
    const stop = async (by: JobsApp, reason: string, failureClass: ParkedJob["failureClass"] = "transient"): Promise<Date> => {
        const job = await claimOf(by)
        const at = clock.now()
        await by.claims.park({ ...writeOf(job), failureClass, reason, build: "build-1" })
        return at
    }
    /** Since when the job stands, as the state read and the frame say it alike; absent when it does not. */
    const sinceOf = async (by: JobsApp): Promise<number | undefined> => {
        const [state, frames] = [await by.states.byJobId(await idOf()), await by.states.byRoots("anna", ["order-1"])]
        const since = state?.parkedSince?.getTime()
        assert.equal(frames.length, 1)
        assert.equal(frames[0]?.parkedSince === undefined ? undefined : Date.parse(frames[0].parkedSince), since, "the frame says the same")
        return since
    }
    /** The clock of the proof runs on, so a time is the one meant when it is close to it. */
    const isAt = (since: number | undefined, at: Date): void => { assert.ok(since !== undefined && Math.abs(since - at.getTime()) < 5000, `${String(since)} is ${String(at.getTime())}`) }

    before(async () => { world = await startWorld() }, { timeout: 180_000 })
    after(async () => { await world.stop() }, { timeout: 60_000 })
    beforeEach(async () => {
        store = await world.store()
        clock = new ProofClock()
        prefix = `proof-${randomUUID()}`
    })
    afterEach(async () => {
        for (const running of apps.splice(0)) await running.stop()
        await store.close()
    })

    void it("a job the sweep tries again and again stands since the first time, in every state between, and shows the last reason", async () => {
        const worker = await byHand()
        assert.equal(await sinceOf(worker), undefined)
        const first = await stop(worker, "away 0")
        for (let round = 1; round <= 3; round += 1) {
            clock.pass(DAY)
            assert.equal((await worker.claims.resume({ sweep: "build-1" })).filter(({ kind }) => kind === QUEUE).length, 1)
            isAt(await sinceOf(worker), first)
            const at = await stop(worker, `away ${String(round)}`)
            isAt(await sinceOf(worker), first)
            const [listed] = await worker.claims.awaitingFix()
            isAt(listed?.parkedSince.getTime(), first)
            isAt(listed?.parkedAt.getTime(), at)
            assert.equal(listed?.reason, `away ${String(round)}`)
        }
    })

    void it("a new build that tries it again changes nothing, and a job that is done stands no more", async () => {
        const worker = await byHand()
        const first = await stop(worker, "a defect", "code")
        clock.pass(DAY)
        assert.equal((await worker.claims.resume({ parkedBefore: "build-2" })).length, 1)
        const job = await claimOf(worker)
        isAt(await sinceOf(worker), first)
        await worker.claims.complete(writeOf(job))
        assert.equal(await sinceOf(worker), undefined)
        assert.deepEqual(await store.admin(`select parked_since from ${store.schema}.jobs where kind = $1`, [QUEUE]), [{ parked_since: null }])
    })

    void it("a retry after the sweep keeps the original wait and does not hand the job back twice", async () => {
        const worker = await byHand()
        const first = await stop(worker, "away")
        clock.pass(DAY)
        const id = await idOf()
        assert.equal((await worker.claims.resume({ sweep: "build-1" })).length, 1)
        assert.equal(await store.manager.transaction((tx) => worker.retries.retryById(tx, id, { by: "anna" })), "running")
        isAt(await sinceOf(worker), first)
        const counts = await store.admin(`select q.resume_count as queued, j.resume_count as claimed
            from ${store.schema}.queue q join ${store.schema}.jobs j on j.job_key = q.id::text where q.id = $1`, [id])
        assert.deepEqual(counts, [{ queued: 1, claimed: 1 }])
    })

    for (const door of ["the retry of the app", "the resume by its id"] as const) {
        void it(`a person who hands it back by ${door} begins the count again`, async () => {
            const worker = await byHand()
            await stop(worker, "away")
            clock.pass(DAY)
            const id = await idOf()
            if (door === "the retry of the app") assert.equal(await store.manager.transaction((tx) => worker.retries.retryById(tx, id, { by: "anna" })), "started")
            else assert.equal((await worker.claims.resume({ jobId: id })).length, 1)
            assert.equal(await sinceOf(worker), undefined)
            clock.pass(DAY)
            const second = await stop(worker, "away again")
            isAt(await sinceOf(worker), second)
        })
    }

    void it("a job that was set aside before the column was there stands since its last time", async () => {
        const worker = await byHand()
        const at = await stop(worker, "away")
        await store.admin(`update ${store.schema}.jobs set parked_since = null`)
        isAt((await worker.claims.awaitingFix())[0]?.parkedSince.getTime(), at)
    })

    void it("a Redis that lost its data does not cut the wait of a job short, and the job is done once it is due", async () => {
        const starts: number[] = []
        const afterMs = 2 * FOLLOWED
        const worker = await app().runs(MAIL, () => {
            starts.push(clock.now().getTime())
            return starts.length === 1 ? Promise.reject(new JobNotNow({ afterMs, reason: "every place is taken" })) : Promise.resolve()
        }).start()
        await worker.write(QUEUE, {})
        await until("it waits", async () => (await jobRows(store, QUEUE))[0]?.status === "failed")
        const due = (await worker.states.byJobId(await idOf()))?.nextTryAt?.getTime() ?? 0
        // the relay has seen by then that Redis wrote the job down, and asks for it no more on its own
        await sleep(3000)
        await world.loseBroker()
        clock.pass(FOLLOWED)
        // several looks at the open rows
        for (let look = 0; look < 4; look += 1) {
            await sleep(1500)
            clock.pass(11_000)
        }
        assert.deepEqual([starts.length, worker.logged(QUEUE_LOG_EVENTS.HandedAgain)], [1, false], "it waits on")
        clock.pass(due - clock.now().getTime() + 1000)
        await until("it is done", async () => (await jobRows(store, QUEUE))[0]?.status === "done", 40_000)
        assert.equal(starts.length, 2)
        assert.ok((starts[1] ?? 0) >= due, `${String(starts[1])} is not before ${String(due)}`)
        assert.equal(worker.logged(QUEUE_LOG_EVENTS.HandedAgain), true)
    })
})
