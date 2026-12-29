import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { join } from "node:path"
import { after, afterEach, before, beforeEach, describe, it } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import type { Subscription } from "rxjs"
import { actOf, JOBS_ERROR_CODES, JobsError, JOBS_LOG_EVENTS, notMade, outsideCall } from "../src/index.ts"
import type { ClaimedJob, JobFollowMessage, JobFollowRequest, JobFrame } from "../src/index.ts"
import { JobsApp } from "./jobs-app.ts"
import type { JobsAppInput } from "./jobs-app.ts"
import { FOLLOWED, PERSONAL } from "./live-declarations.ts"
import { ProofClock } from "./queue-app.ts"
import { RedisHub } from "./redis-hub.ts"
import { startWorld, until } from "./world.ts"
import type { ProofStore, ProofWorld } from "./world.ts"

const ACCESS = { mayFollow: ({ caller, principalId }: JobFollowRequest): Promise<boolean> => Promise.resolve(Reflect.get(caller, "id") === principalId) }
const PASSING = Object.assign(new Error("the provider is away"), { code: "ECONNREFUSED" })

/** What a client has on its screen: the last message of each job, and all of them in their order. */
class Client {
    readonly frames: JobFrame[] = []
    readonly snapshots: (readonly JobFrame[])[] = []
    readonly jobs = new Map<string, JobFrame>()
    ended = false
    subscription: Subscription | undefined

    take(message: JobFollowMessage): void {
        if (message.type === "snapshot") {
            this.snapshots.push(message.data.jobs)
            for (const job of message.data.jobs) this.jobs.set(job.jobId, job)
        } else if (message.type === "job") {
            this.frames.push(message.data)
            this.jobs.set(message.data.jobId, message.data)
        }
    }

    get states(): readonly string[] { return this.frames.map(({ state }) => state) }
}

void describe("the state of a job, pushed and followed, on a real Postgres and Redis", () => {
    let world: ProofWorld
    let store: ProofStore
    let clock: ProofClock
    let prefix: string
    let hub: RedisHub
    const apps: JobsApp[] = []
    const clients: Client[] = []

    const app = (settings: Partial<JobsAppInput> = {}): JobsApp => {
        const made = new JobsApp({ manager: store.manager, schema: store.schema, redis: world.redis, prefix, clock, hub, access: ACCESS, ...settings })
        apps.push(made)
        return made
    }
    const write = (by: JobsApp, more: { readonly root?: string; readonly owner?: string } = {}): Promise<boolean> =>
        by.write("followed", { owner: "anna", root: "order-1", secret: "a text nobody else may read", ...more }, { dedupeKey: `followed:${randomUUID()}`, job: "followed" })
    /** How many of the followed jobs are done; the sweep of the package has rows of its own. */
    const done = async (): Promise<number> => (await store.admin(`select 1 from ${store.schema}.jobs where kind = 'followed' and status = 'done'`)).length
    const connect = async (by: JobsApp, principalId = "anna", roots: readonly string[] = ["order-1"]): Promise<Client> => {
        const client = new Client()
        clients.push(client)
        const stream = await by.follow.follow({ caller: { id: principalId }, principalId, roots })
        client.subscription = stream.subscribe({ next: (message) => { client.take(message) }, complete: () => { client.ended = true } })
        await until("the snapshot is there", () => client.snapshots.length === 1)
        return client
    }
    const listens = (topic: string): Promise<void> => until("the hub listens", async () => (await world.redis.client.pubsub("NUMSUB", topic))[1] !== 0)

    before(async () => { world = await startWorld() })
    after(async () => { await world.stop() })
    beforeEach(async () => {
        store = await world.store()
        clock = new ProofClock()
        prefix = `p${randomUUID().slice(0, 8)}`
        hub = new RedisHub(world.redis)
    })
    afterEach(async () => {
        for (const client of clients.splice(0)) client.subscription?.unsubscribe()
        for (const made of apps.splice(0)) await made.stop()
        hub.stop()
        await store.close()
    })

    void it("a client that follows a job sees each change of it, from the write to the end, by the frames of two apps", async () => {
        const from = new Date()
        const api = await app().start("client")
        const client = await connect(api)
        await listens("jobs:anna:order-1")
        const worker = app()
        await worker.runs(FOLLOWED, async (job: ClaimedJob) => {
            await worker.progress.report(job, 1, 2, "followed.half")
            if (job.resumeCount === 0 && job.attempt === 1) throw PASSING
            if (job.resumeCount === 0) throw new Error("broken")
        }).start()
        await write(api)
        await until("it was set aside", () => client.states.includes("parked"), 40_000)
        const parked = client.frames.at(-1)
        await worker.resumes.request(parked?.jobId)
        await until("it is done", () => client.states.at(-1) === "done")
        assert.deepEqual(client.states, ["queued", "running", "running", "retrying", "running", "running", "parked", "queued", "running", "running", "done"])
        assert.deepEqual(client.frames.map(({ rev }) => rev), client.frames.map((_, index) => index))
        assert.equal(new Set(client.frames.map(({ jobId }) => jobId)).size, 1)
        assert.deepEqual(client.frames[2]?.progress, { done: 1, total: 2, labelKey: "followed.half" })
        const [retrying] = client.frames.filter(({ state }) => state === "retrying")
        assert.ok(new Date(retrying?.nextTryAt ?? 0) > from, "it says when the next start is due")
        assert.deepEqual(client.frames.map(({ id }) => id), hub.published.map(({ id }) => id), "each came by the hub and none by a read")
        assert.doesNotMatch(JSON.stringify([client.frames, hub.published]), /nobody else|broken|away/u)
        assert.deepEqual(await api.states.byRoots("anna", ["order-1"]), [client.frames.at(-1)])
    })

    void it("a job only a person starts again says so, and what it waits for, by the hub and in the first message; the sweep's own says nothing", async () => {
        const api = await app().start("client")
        const client = await connect(api)
        await listens("jobs:anna:order-1")
        const failures = [new Error("timeout"), notMade(new Error("refused"))]
        const worker = app()
        await worker.runs(FOLLOWED, () => Promise.reject(new Error("broken"))).runs(PERSONAL, async (job: ClaimedJob) => {
            await actOf(worker.claims, worker.effects, job, "send", PERSONAL, "send")("1", () => outsideCall(() => Promise.reject(failures.shift() ?? new Error("nothing left"))))
        }).start()
        const payload = { owner: "anna", root: "order-1" }
        await write(api)
        await api.write("personal", payload, { dedupeKey: "personal:1" })
        const waits = (): readonly (string | undefined)[] => client.frames.filter(({ state, queue }) => state === "parked" && queue === "personal").map(({ waitsFor }) => waitsFor)
        const first = async (): Promise<readonly (string | undefined)[]> => (await api.states.byRoots("anna", ["order-1"])).filter(({ queue }) => queue === "personal").map(({ waitsFor }) => waitsFor)
        await until("it waits for a word", () => waits().length === 1)
        assert.deepEqual([waits(), await first()], [["outcome"], ["outcome"]])
        const jobId = client.frames.find(({ queue }) => queue === "personal")?.jobId ?? ""
        assert.equal(await store.manager.transaction((tx) => api.retries.retryById(tx, jobId, { by: "anna", outcome: "notMade" })), "started")
        await until("it waits for a person", () => waits().length === 2)
        assert.deepEqual([waits(), await first()], [["outcome", "person"], ["person"]])
        await until("the other one is stopped too", () => client.frames.some(({ state, queue }) => state === "parked" && queue === "followed"))
        assert.ok(client.frames.filter(({ state, queue }) => state !== "parked" || queue === "followed").every((frame) => !("waitsFor" in frame)))
        const before = client.frames.length
        await assert.rejects(store.manager.transaction(async (tx) => {
            assert.equal(await api.retries.retryById(tx, jobId, { by: "anna" }), "started")
            throw new Error("changed my mind")
        }), /changed my mind/u)
        await sleep(500)
        assert.equal(client.frames.length, before, "a press that is rolled back is told to nobody")
    })

    void it("the sweep, the closing after a restore, the resume of a closed job and a lease that ran out are changes too", async () => {
        const api = await app().start("client")
        const client = await connect(api)
        await listens("jobs:anna:order-1")
        await write(api)
        await store.admin(`update ${store.schema}.queue set sent_at = now()`)
        assert.equal(await api.closure.closeSent(() => undefined), 1)
        await until("closed", () => client.states.at(-1) === "closed")
        const jobId = client.frames[0]?.jobId ?? ""
        await api.claims.resume({ jobId })
        await until("handed back", () => client.states.at(-1) === "queued")
        const claim = (): Promise<unknown> => api.claims.claim({ kind: "followed", job: "followed", jobKey: jobId, payload: {}, workspaceId: null, workspaceLimit: null, correlationId: "r", personOnly: false })
        await claim()
        clock.pass(120_000)
        const again = (await claim()) as { readonly job: ClaimedJob }
        await api.claims.park({ jobId, expectedFencingToken: again.job.fencingToken, failureClass: "transient", reason: "x", build: "b1" })
        clock.pass(3_600_000)
        await api.claims.resume({ sweep: "b1" })
        const last = (await claim()) as { readonly job: ClaimedJob }
        await api.claims.finish({ jobId, expectedFencingToken: last.job.fencingToken }, () => Promise.resolve())
        await until("done", () => client.states.at(-1) === "done")
        assert.deepEqual(client.states, ["queued", "closed", "queued", "running", "running", "parked", "queued", "running", "done"])
        assert.deepEqual(client.frames.map(({ id }) => id), hub.published.map(({ id }) => id))
    })

    void it("a change that is rolled back is told to nobody, a savepoint alone neither", async () => {
        const api = await app().start("client")
        const options = (key: string): { readonly correlationId: string; readonly dedupeKey: string } => ({ correlationId: "r", dedupeKey: `followed:${key}` })
        const payload = (root: string): object => ({ owner: "anna", root })
        await assert.rejects(store.manager.transaction(async (tx) => {
            await api.outbox.write(tx, "followed", payload("lost"), options("lost"))
            throw new Error("undone")
        }))
        await store.manager.transaction(async (tx) => {
            await tx.transaction((inner) => api.outbox.write(inner, "followed", payload("kept-inner"), options("kept-inner")))
            await tx.transaction(async (inner) => {
                await api.outbox.write(inner, "followed", payload("lost-inner"), options("lost-inner"))
                throw new Error("undone")
            }).catch(() => undefined)
            await api.outbox.write(tx, "followed", payload("kept"), options("kept"))
            assert.equal(hub.published.length, 0)
        })
        await until("both are out", () => hub.published.length === 2)
        assert.deepEqual(hub.published.map(({ root }) => root), ["kept-inner", "kept"])
        assert.deepEqual((await store.admin<{ readonly chain_root: string }>(`select chain_root from ${store.schema}.queue order by seq`)).map(({ chain_root: root }) => root), ["kept-inner", "kept"])
    })

    for (const [what, breaks] of [["is away", () => Promise.reject(new Error("away"))], ["never answers", () => new Promise<void>(() => undefined)]] as const) {
        void it(`a hub that ${what} fails, delays and repeats no job, and a client still sees the end`, async () => {
            hub.before = breaks
            const ran: string[] = []
            const worker = await app().runs(FOLLOWED, (job) => { ran.push(job.jobId); return Promise.resolve() }).start()
            const client = await connect(worker)
            const from = Date.now()
            for (let index = 0; index < 20; index += 1) await write(worker)
            await until("all are done", async () => (await done()) === 20, 15_000)
            const seconds = (Date.now() - from) / 1000
            assert.ok(seconds < 10, `twenty jobs took ${String(seconds)} s`)
            assert.equal(new Set(ran).size, 20)
            assert.equal(ran.length, 20)
            await until("the client has read it", () => [...client.jobs.values()].filter(({ state }) => state === "done").length === 20, 20_000)
            await until("the log says it", () => worker.logged(JOBS_LOG_EVENTS.HubAway))
            assert.equal(worker.events.filter(({ event }) => event === JOBS_LOG_EVENTS.HubAway).length, 1)
            assert.equal(worker.events.filter(({ cause }) => cause !== undefined).length, 1, "nothing else went wrong")
        })
    }

    void it("a hub that is slower than the jobs gets fewer states of each, and always the last one", async () => {
        hub.before = () => new Promise((resolve) => { setTimeout(resolve, 10) })
        const worker = app()
        await worker.runs(FOLLOWED, async (job) => {
            for (let part = 1; part <= 10; part += 1) await worker.progress.report(job, part, 10, "k")
            if (job.jobId.endsWith("0")) throw new Error("broken")
        }).start()
        for (let index = 0; index < 100; index += 1) await write(worker)
        await until("all have ended", async () => (await store.admin(`select 1 from ${store.schema}.jobs where kind = 'followed' and status in ('done', 'failed_awaiting_fix')`)).length === 100)
        const stored = await worker.states.byRoots("anna", ["order-1"])
        await until("the hub has the last state of each", () => stored.every(({ id }) => hub.published.some((frame) => frame.id === id)))
        assert.equal(stored.filter(({ state }) => state === "done" || state === "parked").length, 100)
        assert.ok(hub.published.length < 100 * 13, `${String(hub.published.length)} frames of 1300 changes`)
        const last = new Map<string, number>()
        for (const { jobId, rev } of hub.published) {
            assert.ok(rev > (last.get(jobId) ?? -1), "no older state after a newer one")
            last.set(jobId, rev)
        }
    })

    void it("a worker process that is killed between the commit and the frame: who follows in another process sees the end", async () => {
        const api = await app().start("client")
        const client = await connect(api)
        await listens("jobs:anna:order-1")
        const { options } = store.manager.connection
        assert.ok(options.type === "postgres")
        const url = `postgres://${String(options.username)}:${String(options.password)}@127.0.0.1:${String(options.port)}/${String(options.database)}`
        const child = spawn(process.execPath, [join(import.meta.dirname, "live-worker.process.ts"), JSON.stringify({ url, schema: store.schema, host: world.redis.host, port: world.redis.port, prefix })], { stdio: ["ignore", "ignore", "inherit"] })
        let gone = false
        child.once("exit", () => { gone = true })
        await write(api)
        await until("the worker is gone", () => gone, 60_000)
        assert.equal(await done(), 1, "the worker committed before it died")
        // The first catch-up read can beat the exit notification. Only the Redis subscription knows what was pushed.
        await until("the worker's running frame arrives over Redis", () => hub.received.some(({ state }) => state === "running"))
        await until("the client sees the end", () => client.states.at(-1) === "done", 20_000)
        assert.ok(!hub.received.some(({ state }) => state === "done"), "its last frame was never sent")
        assert.equal(client.states.filter((state) => state === "done").length, 1)
        assert.equal(client.jobs.size, 1)
    })

    void it("a stream that opens while jobs change loses none and doubles none", async () => {
        const worker = app()
        await worker.runs(FOLLOWED, async (job) => { for (let done = 1; done <= 20; done += 1) await worker.progress.report(job, done, 20, "k") }).start()
        const following: Client[] = []
        for (let index = 0; index < 30; index += 1) {
            await write(worker)
            following.push(await connect(worker))
        }
        await until("all are done", async () => (await done()) === 30)
        const now = await worker.states.byRoots("anna", ["order-1"])
        assert.equal(now.length, 30)
        await until("each client has what is stored", () => following.every(({ jobs }) => jobs.size === 30 && [...jobs.values()].every(({ state }) => state === "done")), 20_000)
        const byId = (jobs: readonly JobFrame[]): readonly JobFrame[] => [...jobs].sort((one, other) => one.jobId.localeCompare(other.jobId))
        for (const { frames, jobs, snapshots } of following) {
            assert.deepEqual(byId([...jobs.values()]), byId(now))
            const last = new Map((snapshots[0] ?? []).map(({ jobId, rev }) => [jobId, rev]))
            for (const { jobId, rev } of frames) {
                assert.ok(rev > (last.get(jobId) ?? -1), "no change twice and none backwards")
                last.set(jobId, rev)
            }
        }
    })

    void it("a foreign principal and a foreign root give nothing, not even where two names run together", async () => {
        const worker = await app().runs(FOLLOWED, () => Promise.resolve()).start()
        const refused: unknown = await worker.follow.follow({ caller: { id: "bert" }, principalId: "anna", roots: ["order-1"] }).then(() => undefined, (cause: unknown) => cause)
        assert.ok(refused instanceof JobsError && refused.code === JOBS_ERROR_CODES.FollowRefused)
        // bert asks for himself, with the root of anna; and two owners whose parts would make one text
        const [bert, odd, anna] = [await connect(worker, "bert"), await connect(worker, "a", ["b:c"]), await connect(worker)]
        for (const topic of ["jobs:bert:order-1", "jobs:a:b%3Ac", "jobs:anna:order-1"]) await listens(topic)
        await write(worker)
        await write(worker, { owner: "a:b", root: "c" })
        await until("anna sees her job", () => anna.states.includes("done"))
        await until("the other is out", () => hub.published.filter(({ state }) => state === "done").length === 2)
        // over the reads at one and at five seconds
        await new Promise((resolve) => { setTimeout(resolve, 6000) })
        for (const other of [bert, odd]) assert.deepEqual([other.frames, other.snapshots, other.jobs.size], [[], [[]], 0])
    })

    void it("a client whose access ends gets no more, and its subscription is gone", async () => {
        let mayFollow = true
        const worker = await app({ access: { mayFollow: () => Promise.resolve(mayFollow) } }).runs(FOLLOWED, () => Promise.resolve()).start()
        const client = await connect(worker)
        assert.equal(hub.open, 1)
        mayFollow = false
        await until("the stream ends", () => client.ended, 16_000)
        assert.equal(hub.open, 0)
        await write(worker)
        await until("it is out", () => hub.published.some(({ state }) => state === "done"))
        assert.deepEqual(client.frames, [])
    })

    void it("a job without progress is followed by nobody, a producer that names only queue and job is enough, and an app without a hub works", async () => {
        const quiet = await app({ hub: undefined }).runs(FOLLOWED, () => Promise.resolve()).start()
        const client = await connect(quiet)
        await quiet.write("silent", { owner: "anna", root: "order-1" })
        await write(quiet)
        await until("the reads say it", () => client.states.at(-1) === "done", 20_000)
        assert.equal(client.jobs.size, 1)
        assert.deepEqual(await store.admin(`select queue, principal_id, chain_root from ${store.schema}.queue order by seq`), [{ queue: "silent", principal_id: null, chain_root: null }, { queue: "followed", principal_id: "anna", chain_root: "order-1" }])
    })

    void it("a row its producer wrote without the declaration is named by the claim", async () => {
        const worker = await app().runs(FOLLOWED, () => Promise.resolve()).start()
        await store.admin(`select * from ${store.schema}.queue_write('followed', 'followed', '{"owner": "anna", "root": "order-1"}', now(), 'r', 'followed:sql', now(), null, null)`)
        await until("it is out", () => hub.published.some(({ state }) => state === "done"))
        assert.deepEqual((await worker.states.byRoots("anna", ["order-1"])).map(({ state }) => state), ["done"])
        assert.deepEqual(hub.published.map(({ state }) => state), ["running", "done"])
    })
})
