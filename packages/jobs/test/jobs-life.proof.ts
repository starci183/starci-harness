import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import type { ChildProcess } from "node:child_process"
import { randomUUID } from "node:crypto"
import { join } from "node:path"
import { after, afterEach, before, beforeEach, describe, it } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { DataSource } from "typeorm"
import { actOf, completedIn, JOBS_ERROR_CODES, JOBS_LOG_EVENTS, JobsError, outsideCall } from "../src/index.ts"
import type { ClaimedJob, ClaimParams } from "../src/index.ts"
import { FOLLOW_AFTER_MS, FOLLOW_EVERY_MS } from "../src/queue/queue.policy.ts"
import { JOB_LADDERS } from "../src/jobs/jobs.ladders.ts"
import { definitionOf } from "./jobs-declarations.ts"
import { JobsApp, jobRows } from "./jobs-app.ts"
import type { JobsAppInput } from "./jobs-app.ts"
import { openRows, ProofClock } from "./queue-app.ts"
import { startWorld, until } from "./world.ts"
import type { ProofStore, ProofWorld } from "./world.ts"

const writeOf = (job: ClaimedJob): { readonly jobId: string; readonly expectedFencingToken: number } => ({ jobId: job.jobId, expectedFencingToken: job.fencingToken })

const codeOf = async (attempt: Promise<unknown>): Promise<string | undefined> => {
    const cause: unknown = await attempt.then(() => undefined, (error: unknown) => error)
    return cause instanceof JobsError ? cause.code : undefined
}

void describe("the life of a job through JobsModule, on a real Postgres and Redis", () => {
    let world: ProofWorld
    let store: ProofStore
    let clock: ProofClock
    let prefix: string
    const apps: JobsApp[] = []
    const children: ChildProcess[] = []

    const app = (settings: Partial<JobsAppInput> = {}): JobsApp => {
        const made = new JobsApp({ manager: store.manager, schema: store.schema, redis: world.redis, prefix, clock, ...settings })
        apps.push(made)
        return made
    }

    /** Starts a worker in a process of its own and kills it once it has acted. */
    const killWhileActing = async (settle: "repeatable" | "person", acts = 1): Promise<void> => {
        const { options } = store.manager.connection
        assert.ok(options.type === "postgres")
        const url = `postgres://${String(options.username)}:${String(options.password)}@127.0.0.1:${String(options.port)}/${String(options.database)}`
        const settings = JSON.stringify({ url, schema: store.schema, host: world.redis.host, port: world.redis.port, prefix, settle })
        const child = spawn(process.execPath, [join(import.meta.dirname, "jobs-worker.process.ts"), settings], { stdio: ["ignore", "ignore", "inherit"] })
        children.push(child)
        await until("the worker has acted", async () => (await actsOf()).length === acts, 120_000)
        const gone = new Promise((resolve) => child.once("exit", resolve))
        child.kill("SIGKILL")
        await gone
    }
    const actsOf = (): Promise<{ readonly worker: string }[]> => store.admin(`select worker from ${store.schema}.acts order by at`)

    before(async () => { world = await startWorld() })
    after(async () => { await world.stop() })
    beforeEach(async () => {
        store = await world.store()
        await store.admin(`create table ${store.schema}.acts (job_id uuid, worker text, at timestamptz default clock_timestamp()); grant select, insert on ${store.schema}.acts to jobs_app`)
        clock = new ProofClock()
        prefix = `proof-${randomUUID()}`
    })
    afterEach(async () => {
        for (const child of children.splice(0)) child.kill("SIGKILL")
        for (const running of apps.splice(0)) await running.stop()
        await store.close()
    })

    void it("refuses to start on a database without the migration, before any worker runs", async () => {
        const bare = await world.store({ migrated: false })
        const refused = new JobsApp({ manager: bare.manager, schema: bare.schema, redis: world.redis, prefix })
        const cause: unknown = await refused.start().then(() => undefined, (error: unknown) => error)
        assert.ok(cause instanceof JobsError)
        assert.equal(cause.code, JOBS_ERROR_CODES.SchemaOutdated)
        const line = refused.events.find(({ event }) => event === JOBS_LOG_EVENTS.SchemaRefused)
        assert.ok(line?.cause instanceof Error)
        assert.match(line.cause.message, /node_modules\/@starci\/jobs\/migrations\/0001_jobs\.sql/u)
        const client = new JobsApp({ manager: bare.manager, schema: bare.schema, redis: world.redis, prefix })
        assert.equal(await codeOf(client.start("client")), JOBS_ERROR_CODES.SchemaOutdated)
        assert.equal((await world.redis.client.keys(`${prefix}*`)).length, 0, "nothing reached the broker")
    })

    void it("a broker that loses everything loses no job", async () => {
        const seen: unknown[] = []
        const writer = await app({ queues: { skip: ["orders"] } }).start()
        for (const n of [1, 2, 3]) await writer.write("orders", { n })
        await until("the rows are handed over", async () => (await store.admin("select 1 from app_jobs.queue where sent_at is null")).length === 0)
        await world.loseBroker()
        await app().runs(definitionOf("orders"), (job) => { seen.push(Reflect.get(job.payload, "n")); return Promise.resolve() }).start()
        clock.pass(FOLLOW_AFTER_MS + FOLLOW_EVERY_MS + 1000)
        await until("every job is done", async () => (await openRows(store)) === 0)
        assert.deepEqual(seen.sort(), [1, 2, 3])
    })

    void it("a worker that dies in the middle of a job: another one takes the job, and acts again when the act may be repeated", async () => {
        const writer = await app({ queues: { skip: ["mail"] } }).start()
        await writer.write("mail", {})
        await killWhileActing("repeatable")
        const definition = definitionOf("mail", { effects: [{ name: "send", settle: "repeatable" }] })
        const attempts: number[] = []
        const second = app()
        await second
            .runs(definition, async (job) => {
                attempts.push(job.attempt)
                await actOf(second.claims, second.effects, job, "send", definition, "send")("1", () => outsideCall(async () => { await store.admin("insert into app_jobs.acts (worker) values ('second')") }))
            })
            .start()
        await until("the job is done", async () => (await openRows(store)) === 0, 90_000)
        assert.deepEqual(attempts, [2], "the start of the dead worker is counted")
        assert.deepEqual((await actsOf()).map(({ worker }) => worker), ["killed", "second"])
    })

    void it("a job whose every worker is killed is set aside once its starts are used up: a kill gives nothing back", async () => {
        const writer = await app({ queues: { skip: ["mail"] } }).start()
        await writer.write("mail", {})
        const { starts } = JOB_LADDERS.background
        // about a minute each: BullMQ hands the job of a dead worker out again once its lock ran out
        for (let start = 1; start <= starts; start += 1) await killWhileActing("repeatable", start)
        const last = await app().runs(definitionOf("mail"), () => Promise.reject(new Error("it must not start"))).start()
        await until("the job is set aside", async () => (await jobRows(store, "mail"))[0]?.status === "failed_awaiting_fix", 120_000)
        assert.deepEqual([(await actsOf()).length, last.parked.length], [starts, 1])
        assert.match(last.parked[0]?.reason ?? "", /every start ended with its worker/u)
    })

    void it("a worker that dies after an act nobody can check: the job is set aside, and acts again only at a person's word", async () => {
        const definition = definitionOf("mail", { effects: [{ name: "send", settle: "person" }] })
        const second = app()
        second.runs(definition, async (job) => {
            await actOf(second.claims, second.effects, job, "send", definition, "send")("1", () => outsideCall(async () => { await store.admin("insert into app_jobs.acts (worker) values ('second')") }))
        })
        const writer = await app({ queues: { skip: ["mail"] } }).start()
        await writer.write("mail", {})
        await killWhileActing("person")
        await second.start()
        await until("the job is set aside", async () => (await jobRows(store, "mail"))[0]?.status === "failed_awaiting_fix", 90_000)
        const [parked] = await jobRows(store, "mail")
        assert.equal(parked?.error, JOBS_ERROR_CODES.EffectOutcomeUnknown)
        assert.deepEqual(second.parked.map(({ jobId, reason }) => ({ jobId, reason })), [{ jobId: parked.id, reason: JOBS_ERROR_CODES.EffectOutcomeUnknown }])
        assert.equal((await actsOf()).length, 1, "it did not act")

        assert.equal((await second.claims.resume({ parkedBefore: "build-2" })).length, 0, "a new build does not decide for a person")

        await second.resumes.request(parked.id)
        await until("the job is done", async () => (await jobRows(store, "mail"))[0]?.status === "done")
        assert.deepEqual((await actsOf()).map(({ worker }) => worker), ["killed", "second"])
    })

    void it("a job that runs longer than its claim is not taken by another worker", async () => {
        const runs: number[] = []
        const slow = async (job: ClaimedJob): Promise<void> => {
            runs.push(job.fencingToken)
            await sleep(5000)
        }
        const first = await app({ worker: { leaseMs: 1500 } }).runs(definitionOf("video"), slow).start()
        await app({ worker: { leaseMs: 1500 } }).runs(definitionOf("video"), slow).start()
        await first.write("video", {})
        await until("it runs", () => runs.length === 1)
        // a second delivery of the same job, as a broker makes it that thinks the first worker dead
        await sleep(3000)
        const [row] = await store.admin<{ readonly id: string }>("select id from app_jobs.queue where queue = 'video'")
        const params: ClaimParams = { kind: "video", job: "video", jobKey: row?.id ?? "", workspaceId: null, workspaceLimit: null, personOnly: false, correlationId: "proof", payload: {} }
        const answer = await first.claims.claim(params)
        assert.equal(answer.state === "waits" ? answer.deferral.reason : answer.state, "held")
        await until("the job is done", async () => (await jobRows(store, "video"))[0]?.status === "done")
        assert.deepEqual(runs, [1])
        assert.equal((await jobRows(store, "video"))[0]?.token, 1)
    })

    void it("two workers at once run each job once, and a workspace no more than its share", async () => {
        const runs = new Map<string, number>()
        const workspaceId = randomUUID()
        let running = 0
        let most = 0
        const work = async (job: ClaimedJob): Promise<void> => {
            runs.set(job.jobId, (runs.get(job.jobId) ?? 0) + 1)
            if (job.workspaceId !== null) most = Math.max(most, (running += 1))
            await sleep(50)
            if (job.workspaceId !== null) running -= 1
        }
        const options = { workspaceConcurrency: { default: 2 } }
        const first = await app(options).runs(definitionOf("index"), work).start()
        await app(options).runs(definitionOf("index"), work).start()
        for (let n = 0; n < 40; n += 1) await first.write("index", { n }, n < 8 ? { workspaceId } : {})
        await until("all are done", async () => (await openRows(store)) === 0, 60_000)
        assert.equal(runs.size, 40)
        assert.ok([...runs.values()].every((count) => count === 1))
        assert.equal(most, 2)
        assert.ok((await jobRows(store, "index")).every(({ starts, status }) => starts === 1 && status === "done"))
    })

    void it("a worker that lost its claim can write nothing more", async () => {
        const writer = await app({ queues: { skip: ["orders"] } }).start()
        await writer.write("orders", {})
        const [row] = await store.admin<{ readonly id: string }>("select id from app_jobs.queue")
        const params: ClaimParams = { kind: "orders", job: "orders", jobKey: row?.id ?? "", workspaceId: null, workspaceLimit: null, personOnly: false, correlationId: "proof", payload: {} }
        const old = await writer.claims.claim(params)
        clock.pass(61_000)
        const fresh = await writer.claims.claim(params)
        assert.ok(old.state === "claimed" && fresh.state === "claimed")
        assert.deepEqual([old.job.fencingToken, fresh.job.fencingToken], [1, 2])
        const act = (): Promise<unknown> => store.admin("insert into app_jobs.acts (worker) values ('old')")
        assert.equal(await codeOf(writer.claims.withFence(writeOf(old.job), act)), JOBS_ERROR_CODES.FencedOut)
        assert.equal(await codeOf(writer.claims.complete(writeOf(old.job))), JOBS_ERROR_CODES.FencedOut)
        assert.equal(await codeOf(writer.claims.advance({ ...writeOf(old.job), step: "paid" })), JOBS_ERROR_CODES.FencedOut)
        assert.equal(await writer.claims.heartbeat(writeOf(old.job)), false)
        assert.equal((await actsOf()).length, 0)
        await writer.claims.complete(writeOf(fresh.job))
    })

    void it("a job set aside is over until a person hands it back; then it runs again where it stood, and does not repeat an act it made", async () => {
        const definition = definitionOf("export", { effects: [{ name: "upload", settle: "repeatable" }] })
        const seen: (string | null)[] = []
        let fixed = false
        const worker = app()
        await worker
            .runs(definition, async (job) => {
                seen.push(job.currentStep)
                await actOf(worker.claims, worker.effects, job, "upload", definition, "upload")("file", () => outsideCall(async () => { await store.admin("insert into app_jobs.acts (worker) values ('upload')") }))
                if (job.currentStep === null) await worker.claims.advance({ ...writeOf(job), step: "uploaded" })
                if (!fixed) throw new Error("a defect")
            })
            .start()
        await worker.write("export", {}, { dedupeKey: "export:1" })
        await until("it is set aside", async () => (await worker.states.byDedupeKey("export:1"))?.state === "parked")
        await until("somebody is told", () => worker.alerts.length === 1)
        const [parked] = await worker.claims.awaitingFix()
        assert.equal(parked?.failureClass, "code")
        assert.equal(parked.reason, "Error: a defect")
        await until("its row is over", async () => (await openRows(store)) === 0)

        fixed = true
        const cli = await app().start("client")
        await cli.resumes.request(parked.jobId)
        await until("it is done", async () => (await cli.states.byDedupeKey("export:1"))?.state === "done")
        assert.deepEqual(seen, [null, "uploaded"])
        assert.equal((await actsOf()).length, 1)
        assert.equal((await jobRows(store, "export"))[0]?.resumes, 1)
    })

    void it("an alert that was not raised comes again, from a worker that failed to raise it and from one that died before it did", async () => {
        const broken = (): Promise<void> => Promise.reject(new Error("a defect"))
        const writer = await app({ queues: { skip: ["orders"] } }).start()
        await writer.write("orders", {})
        const [row] = await store.admin<{ readonly id: string }>("select id from app_jobs.queue")
        const claimed = await writer.claims.claim({ kind: "orders", job: "orders", jobKey: row?.id ?? "", workspaceId: null, workspaceLimit: null, personOnly: false, correlationId: "proof", payload: {} })
        assert.ok(claimed.state === "claimed")
        // the worker sets the job aside and dies
        assert.deepEqual(await writer.claims.park({ ...writeOf(claimed.job), failureClass: "code", reason: "a defect", build: "build-1" }), { alertDue: true, givenUp: true, told: false })
        const worker = await app({ alertFailures: 1 }).runs(definitionOf("orders"), broken).start()
        await until("raising it failed", () => worker.logged(JOBS_LOG_EVENTS.AlertFailed))
        assert.equal(await openRows(store), 1, "the delivery is not over while nobody was told")
        await until("the alert is raised", () => worker.alerts.length > 0, 90_000)
        await until("the row is over", async () => (await openRows(store)) === 0)
        assert.deepEqual(worker.parked.map(({ jobId, reason, build }) => ({ jobId, reason, build })), [{ jobId: claimed.job.jobId, reason: "a defect", build: "build-1" }])
    })

    void it("the sweep hands back what an older process set aside after the new build had started, and leaves a defect of its own build", async () => {
        const writer = await app({ queues: { skip: ["old", "own"] }, worker: { build: "build-2" } }).start()
        const parkUnder = async (queue: string, build: string): Promise<void> => {
            await writer.write(queue, {})
            const [row] = await store.admin<{ readonly id: string }>("select id from app_jobs.queue where queue = $1", [queue])
            const claimed = await writer.claims.claim({ kind: queue, job: queue, jobKey: row?.id ?? "", workspaceId: null, workspaceLimit: null, personOnly: false, correlationId: "proof", payload: {} })
            assert.ok(claimed.state === "claimed")
            await writer.claims.park({ ...writeOf(claimed.job), failureClass: "code", reason: "a defect", build })
        }
        await parkUnder("old", "build-1")
        await parkUnder("own", "build-2")
        assert.equal((await writer.claims.resume({ sweep: "build-2" })).length, 0, "not before its rest")
        clock.pass(301_000)
        assert.deepEqual((await writer.claims.resume({ sweep: "build-2" })).map(({ kind }) => kind), ["old"])
    })

    void it("a job an old process sets aside while the new build already runs is handed back by the sweep, and done", async () => {
        const newer = await app({ queues: { skip: ["orders"] }, worker: { build: "build-2" } }).start()
        let fixed = false
        const work = (): Promise<void> => (fixed ? Promise.resolve() : Promise.reject(new Error("a defect")))
        const older = await app({ queues: { skip: ["platform.jobs.sweep"] } }).runs(definitionOf("orders"), work).start()
        await older.write("orders", {})
        await until("the old process set it aside", async () => (await jobRows(store, "orders"))[0]?.status === "failed_awaiting_fix" && (await openRows(store)) === 0)
        fixed = true
        clock.pass(301_000)
        // the sweep of the new build; one at a person's word may be worked by the older process, which leaves what its own build set aside
        assert.equal((await newer.claims.resume({ sweep: "build-2" })).length, 1)
        await until("it is done", async () => (await jobRows(store, "orders"))[0]?.status === "done")
        assert.equal((await jobRows(store, "orders"))[0]?.resumes, 1)
    })

    void it("a new build hands back what an earlier one set aside, but not a job only a person hands back; so does it with a tick, which has no row in the outbox", async () => {
        const schedulers = [{ queue: "nightly", id: "nightly", everyMs: 3_600_000 }]
        const broken = (): Promise<void> => Promise.reject(new Error("a defect"))
        const old = await app({ queues: { schedulers } }).runs(definitionOf("orders"), broken).runs(definitionOf("refund", { resume: "person" }), broken).runs(definitionOf("nightly"), broken).start()
        await old.write("orders", {})
        await old.write("refund", {})
        await until("all three are set aside", async () => (await old.claims.awaitingFix()).length === 3)
        await old.stop()

        const ran: string[] = []
        const work = (job: ClaimedJob): Promise<void> => { ran.push(job.kind); return Promise.resolve() }
        const next = await app({ queues: { schedulers }, worker: { build: "build-2" } }).runs(definitionOf("orders"), work).runs(definitionOf("refund"), work).runs(definitionOf("nightly"), work).start()
        await until("the two are done", () => ran.length === 2)
        await sleep(500)
        assert.deepEqual(ran.sort(), ["nightly", "orders"])
        assert.deepEqual((await next.claims.awaitingFix()).map(({ kind }) => kind), ["refund"])
    })

    void it("a failure that passes is tried again after its pause, and the next job and the end of this one are one commit", async () => {
        const order: string[] = []
        const worker = app()
        await worker
            .runs(definitionOf("first"), async (job) => {
                order.push(`first ${String(job.attempt)}`)
                await completedIn(worker.claims, job, async (tx) => {
                    await worker.outbox.write(tx, "second", {}, { correlationId: job.correlationId, dedupeKey: `second:${job.jobId}` })
                    if (job.attempt === 1) throw Object.assign(new Error("the provider is away"), { code: "ECONNRESET" })
                })
            })
            .runs(definitionOf("second"), (job) => { order.push(`second for ${job.correlationId}`); return Promise.resolve() })
            .start()
        const startedAt = Date.now()
        await worker.write("first", {}, { correlationId: "request-1" })
        await until("the chain is done", async () => (await openRows(store)) === 0 && order.length === 3)
        assert.deepEqual(order, ["first 1", "first 2", "second for request-1"])
        assert.ok(Date.now() - startedAt >= 5000, "the pause of the ladder")
        assert.equal(worker.alerts.length, 0)
    })

    void it("a database that is away while a job ends does not lose the job", async () => {
        const source = new DataSource({ ...store.manager.connection.options })
        await source.initialize()
        const worker = new JobsApp({ manager: source.manager, schema: store.schema, redis: world.redis, prefix, clock, worker: { leaseMs: 3000 } })
        apps.push(worker)
        let runs = 0
        await worker
            .runs(definitionOf("orders"), async () => {
                runs += 1
                if (runs === 1) await store.admin("select pg_terminate_backend(pid) from pg_stat_activity where usename = 'jobs_app' and datname = current_database()")
            })
            .start()
        await worker.write("orders", {})
        await until("the job is done", async () => (await openRows(store)) === 0 && (await jobRows(store, "orders"))[0]?.status === "done", 60_000)
        await worker.stop()
        await source.destroy()
    })
})
