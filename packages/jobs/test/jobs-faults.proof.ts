import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { createServer } from "node:http"
import type { Server } from "node:http"
import type { AddressInfo } from "node:net"
import { join } from "node:path"
import { after, afterEach, before, describe, it } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import type { EntityManager } from "typeorm"
import { actOf, JOBS_ERROR_CODES, JOBS_LOG_EVENTS, JobsError, outsideCall, QUEUE_LOG_EVENTS } from "../src/index.ts"
import type { ClaimedJob, ClosedJob, ClosedJobItems, GuardedWrite } from "../src/index.ts"
import { LET_GO_TOKENS_MAX } from "../src/jobs/jobs.claims.ts"
import { JOB_LADDERS } from "../src/jobs/jobs.ladders.ts"
import { definitionOf } from "./jobs-declarations.ts"
import { jobRows, JobsApp } from "./jobs-app.ts"
import type { JobsAppInput } from "./jobs-app.ts"
import { openRows, ProofClock } from "./queue-app.ts"
import { throughWire, wireTo } from "./wire.ts"
import type { Wire } from "./wire.ts"
import { APP_ROLE, startWorld, until } from "./world.ts"
import type { ProofStore, ProofWorld } from "./world.ts"

/** Long enough for the relay to ask for an open row again, on the clock of the proof. */
const FOLLOWED = 130_000
/** A quarter of an hour, after which a rollout counts as over. */
const ROLLED_OUT = 900_000

/** True when the promise settles in time. */
const within = async (ms: number, work: Promise<unknown>): Promise<boolean> => {
    const abort = new AbortController()
    const late = sleep(ms, false, { signal: abort.signal }).catch(() => false)
    const answer = await Promise.race([work.then(() => true, () => true), late])
    abort.abort()
    return answer
}

/** The connection of a store that answers with the name of another database, so that both registrations build the same keys in Redis. */
const calledAs = (database: string, { manager }: ProofStore): EntityManager => {
    const query = (sql: string, parameters?: unknown[]): Promise<unknown> => (sql.includes("current_database()") ? Promise.resolve([{ database }]) : manager.query(sql, parameters))
    return Object.create(manager, { query: { value: query } }) as EntityManager
}

void describe("the faults a review of the package found, on a real Postgres and Redis", () => {
    let world: ProofWorld
    const apps = new Set<JobsApp>()
    const wires = new Set<Wire>()
    const appOf = (store: ProofStore, input: Partial<JobsAppInput> = {}): JobsApp => {
        const app = new JobsApp({ manager: store.manager, schema: store.schema, redis: world.redis, prefix: `proof-${randomUUID()}`, ...input })
        apps.add(app)
        return app
    }
    const stopAll = async (): Promise<void> => {
        await Promise.all([...apps].map((app) => within(20_000, app.stop())))
        apps.clear()
        for (const wire of wires) wire.close()
        wires.clear()
    }
    const wired = async (port: number): Promise<Wire> => {
        const wire = await wireTo(port)
        wires.add(wire)
        return wire
    }
    const statusOf = async (store: ProofStore, queue: string): Promise<string | undefined> => (await jobRows(store, queue))[0]?.status
    /** The relay marks a row once Redis has written it down, which may be after its job began. */
    const handedOver = (store: ProofStore): Promise<void> => until("the rows are marked as handed over", async () => (await store.admin(`select 1 from ${store.schema}.queue where sent_at is null`)).length === 0)
    const claimOf = async (app: JobsApp, store: ProofStore, queue: string): Promise<ClaimedJob> => {
        const [row] = await store.admin<{ readonly id: string }>(`select id from ${store.schema}.queue where queue = $1`, [queue])
        const answer = await app.claims.claim({ kind: queue, job: queue, jobKey: row?.id ?? "", workspaceId: null, workspaceLimit: null, personOnly: false, correlationId: "proof", payload: {} })
        assert.ok(answer.state === "claimed")
        return answer.job
    }

    before(async () => { world = await startWorld() }, { timeout: 180_000 })
    // also after a case that failed: an app or a wire that is left open keeps the process for ever
    afterEach(async () => {
        await stopAll()
        await until("no closed app has a connection left", async () => !String(await world.redis.client.call("CLIENT", "LIST")).includes("name=proof-"))
    }, { timeout: 60_000 })
    after(async () => { await world.stop() }, { timeout: 60_000 })

    for (const [what, unsent] of [["lost its last commits", false], ["went back to before the hand-over", true]] as const) {
        void it(`a database that ${what} while Redis holds the job as finished: the job runs again`, async () => {
            const store = await world.store()
            const clock = new ProofClock()
            let runs = 0
            const app = await appOf(store, { clock }).runs(definitionOf("mail"), () => { runs += 1; return Promise.resolve() }).start()
            await app.write("mail", {})
            await until("the first run is over", async () => (await openRows(store)) === 0)
            await store.admin(`delete from ${store.schema}.jobs`)
            await store.admin(`update ${store.schema}.queue set ended_at = null, sent_at = ${unsent ? "null" : "sent_at"}`)
            clock.pass(FOLLOWED)
            await until("the job runs again", () => runs === 2, 20_000)
            await until("it is over", async () => (await openRows(store)) === 0)
            assert.equal(app.alerts.length, 0)
        })
    }

    for (const shared of [false, true]) {
        void it(shared ? "the twin: two databases that do share their keys take each other's jobs, and the case above sees it" : "two databases on one Redis under one prefix keep their jobs apart, and a delivery of nobody's is told of", async () => {
            const [first, second] = [await world.store(), await world.store()]
            const input = { prefix: `proof-${randomUUID()}`, clock: new ProofClock() }
            let broken = true
            const work = (): Promise<void> => (broken ? Promise.reject(new TypeError("broken")) : Promise.resolve())
            const mine = await appOf(first, input).runs(definitionOf("mail"), work).start()
            const other = appOf(second, { ...input, ...(shared ? { manager: calledAs(first.database, second) } : {}) }).runs(definitionOf("mail"), work)
            const requestsDone = async (): Promise<number> => (await jobRows(first, "platform.jobs.sweep")).filter(({ status }) => status === "done").length
            await mine.write("mail", {})
            await until("the job is set aside", async () => (await statusOf(first, "mail")) === "failed_awaiting_fix")
            broken = false
            const [parked] = await jobRows(first, "mail")
            await other.start()
            for (let index = 0; index < 10; index += 1) await mine.resumes.request(parked?.id)
            if (shared) {
                await until("the other one got a job of the first", () => other.logged(JOBS_LOG_EVENTS.DeliveryUnknown))
                await handedOver(first)
                await sleep(3000)
                assert.ok((await requestsDone()) < 10, "a request the other one took is not done")
                return
            }
            await until("every request ran in its own database", async () => (await requestsDone()) >= 10)
            // the relay hands the resumed job out after the request that opened it is done
            await until("the job is done", async () => (await statusOf(first, "mail")) === "done")
            assert.deepEqual([other.alerts.length, other.logged(JOBS_LOG_EVENTS.DeliveryUnknown)], [0, false], "the other one got nothing")
            const answer = await other.claims.claim({ kind: "mail", job: "mail", jobKey: randomUUID(), workspaceId: null, workspaceLimit: null, personOnly: false, correlationId: "proof", payload: {} })
            assert.deepEqual([answer.state, other.logged(JOBS_LOG_EVENTS.DeliveryUnknown)], ["over", true])
        })
    }

    void it("a database that goes away in the commit of the last write: the job is done once", async () => {
        const store = await world.store()
        await store.admin(`create table ${store.schema}.acts (job_id uuid); grant select, insert on ${store.schema}.acts to jobs_app`)
        const wire = await wired(Number(Reflect.get(store.manager.connection.options, "port")))
        const source = await throughWire(store, wire.port)
        let runs = 0
        const app = appOf(store, { manager: source.manager }).runs(definitionOf("finish"), async (job) => {
            runs += 1
            await app.claims.finish({ jobId: job.jobId, expectedFencingToken: job.fencingToken }, async (tx) => {
                await tx.query(`insert into ${store.schema}.acts (job_id) values ($1)`, [job.jobId])
                wire.swallowAnswer = (chunk) => {
                    if (!chunk.includes("COMMIT")) return false
                    wire.swallowAnswer = undefined
                    return true
                }
            })
        })
        await app.start()
        await app.write("finish", {})
        await until("its row has ended", async () => (await openRows(store)) === 0, 60_000)
        const [acts] = await store.admin<{ readonly n: number }>(`select count(*)::int as n from ${store.schema}.acts`)
        assert.deepEqual({ runs, acts: acts?.n, alerts: app.alerts.length }, { runs: 1, acts: 1, alerts: 0 })
        await stopAll()
        await source.destroy()
    })

    void it("a queue nobody works is an error in the log", async () => {
        const store = await world.store()
        const clock = new ProofClock()
        const app = await appOf(store, { clock }).runs(definitionOf("receipt"), () => Promise.resolve()).start()
        await app.write("receipts", {})
        await until("it is told", () => { clock.pass(FOLLOWED); return app.logged(QUEUE_LOG_EVENTS.NoWorker) }, 20_000)
        assert.deepEqual(app.events.find(({ event }) => event === QUEUE_LOG_EVENTS.NoWorker)?.fields, { queue: "receipts" })
    })

    void it("a job whose work never ends is an alert, once: not again from the worker that takes it over", async () => {
        const store = await world.store()
        const app = await appOf(store, { worker: { leaseMs: 300 } }).runs(definitionOf("hangs"), () => new Promise(() => undefined)).start()
        await app.write("hangs", {})
        await until("somebody is told", async () => (await store.admin(`select 1 from ${store.schema}.jobs where long_alerted_at is not null`)).length === 1, 30_000)
        assert.equal(await statusOf(store, "hangs"), "running")
        assert.deepEqual(app.alerts.map(({ kind, action }) => [kind, action]), [["flow-long", "look"]])
        await until("the log tells it again", () => app.events.filter(({ event }) => event === JOBS_LOG_EVENTS.StillRunning).length > 1, 30_000)
        assert.equal(app.alerts.length, 1)
        // its worker is gone, as far as the database can tell
        await store.admin(`update ${store.schema}.jobs set claimed_by = 'gone', fencing_token = fencing_token + 1, lease_expires_at = now() - interval '1 minute'`)
        const taken = await claimOf(app, store, "hangs")
        assert.equal(await app.claims.longAlertDue({ jobId: taken.jobId, expectedFencingToken: taken.fencingToken }), false)
    })

    void it("a job the sweep tries in vain is told of twice: when it is set aside, and when nothing tries it any more", async () => {
        const store = await world.store()
        const clock = new ProofClock()
        const away = Object.assign(new Error("the provider is away"), { code: "ECONNRESET" })
        const app = await appOf(store, { clock }).runs(definitionOf("mail"), () => Promise.reject(away)).start()
        await app.write("mail", {})
        for (let resumes = 0; resumes <= 3; resumes += 1) {
            // its next start is the last one of the ladder, so that the proof does not wait for all of them
            await until("it failed once", async () => (await store.admin(`with failed as (update ${store.schema}.jobs set starts = 3 where status = 'failed' and starts = 1 returning id) select id from failed`)).length > 0, 30_000)
            await until(`it is set aside after ${String(resumes)} resumes`, async () => {
                const [row] = await jobRows(store, "mail")
                return row?.status === "failed_awaiting_fix" && row.resumes === resumes
            }, 30_000)
            if (resumes === 0) await until("somebody is told", () => app.alerts.length === 1)
            if (resumes === 3) break
            assert.equal(app.alerts.length, 1, "while the sweep still tries, nobody is told again")
            // past the pause of the sweep, which doubles with every resume
            clock.pass(301_000 * 2 ** resumes)
            await app.resumes.request()
        }
        await until("somebody is told that it is given up", () => app.alerts.length === 2)
        assert.deepEqual(app.alerts.map((alert) => [alert.kind, "triedAgain" in alert && alert.triedAgain, alert.resumeCount]), [["flow-parked", true, 0], ["flow-given-up", false, 3]])
        clock.pass(86_400_000)
        assert.equal((await app.claims.resume({ sweep: "build-1" })).length, 0)
        assert.equal(app.alerts.length, 2)
    })

    void it("a guarded write inside the fenced transaction of its job does not wait for itself", async () => {
        const store = await world.store()
        const app = appOf(store).runs(definitionOf("inner"), async (job) => {
            const write = { jobId: job.jobId, expectedFencingToken: job.fencingToken }
            await app.claims.withFence(write, () => app.claims.advance({ ...write, step: "two" }))
        })
        await app.start()
        await app.write("inner", {})
        await until("the job is done", async () => (await statusOf(store, "inner")) === "done", 10_000)
        assert.equal((await jobRows(store, "inner"))[0]?.step, "two")
    })

    void it("a tick set aside whose alert failed before Redis lost its data is told of by the sweep", async () => {
        const store = await world.store()
        const clock = new ProofClock()
        const schedulers = [{ queue: "tick", id: "once", everyMs: 3_600_000 }]
        const app = await appOf(store, { clock, alertFailures: 1, queues: { schedulers } }).runs(definitionOf("tick"), () => Promise.reject(new TypeError("broken"))).start()
        await until("the alert failed", () => app.logged(JOBS_LOG_EVENTS.AlertFailed), 30_000)
        await world.loseBroker()
        clock.pass(ROLLED_OUT)
        await app.resumes.request()
        await until("somebody is told", async () => (await store.admin(`select 1 from ${store.schema}.jobs where status = 'failed_awaiting_fix' and alerted_at is null`)).length === 0, 30_000)
        assert.ok(app.alerts.length >= 1)
    })

    void it("a person's resume runs where every process works only some queues", async () => {
        const store = await world.store()
        let broken = true
        const app = await appOf(store, { queues: { only: ["a"] } }).runs(definitionOf("a"), () => (broken ? Promise.reject(new TypeError("broken")) : Promise.resolve())).start()
        await app.write("a", {})
        await until("the job is set aside", async () => (await statusOf(store, "a")) === "failed_awaiting_fix")
        broken = false
        await app.resumes.request((await jobRows(store, "a"))[0]?.id)
        await until("it is done", async () => (await statusOf(store, "a")) === "done")
    })

    void it("while Redis is away an app starts, holds no transaction and stops; what was written meanwhile is done afterwards", async () => {
        const store = await world.store()
        const wire = await wired(world.redis.port)
        const input = { prefix: `proof-${randomUUID()}`, redis: { ...world.redis, host: "127.0.0.1", port: wire.port } }
        let runs = 0
        const work = (): Promise<void> => { runs += 1; return Promise.resolve() }
        wire.cut()
        const late = appOf(store, input).runs(definitionOf("x"), work)
        assert.ok(await within(20_000, late.start()), "it is up")
        wire.mend()
        await late.write("x", {})
        await until("it works once Redis is back", () => runs === 1, 40_000)
        await handedOver(store)
        wire.cut()
        await late.write("x", {})
        await sleep(3000)
        const [held] = await store.admin<{ readonly idle: number }>("select count(*) filter (where state = 'idle in transaction')::int as idle from pg_stat_activity where datname = current_database()")
        assert.equal(held?.idle, 0)
        assert.ok(await within(20_000, late.stop()), "it stops")
        await appOf(store, { prefix: input.prefix }).runs(definitionOf("x"), work).start()
        await until("the job written meanwhile is done", () => runs === 2)
    })

    for (const [when, work] of [["while Redis is away", "done"], ["in the middle of a job that never ends", "endless"], ["and its job ends with it", "obeying"], ["before its job ends", "late"]] as const) {
        void it(`a process that closes its app ${when} ends by itself`, async () => {
            const store = await world.store()
            const wire = await wired(world.redis.port)
            const { options } = store.manager.connection
            assert.ok(options.type === "postgres")
            const url = `postgres://${String(options.username)}:${String(options.password)}@127.0.0.1:${String(options.port)}/${String(options.database)}`
            const settings = JSON.stringify({ url, schema: store.schema, host: "127.0.0.1", port: wire.port, prefix: `proof-${randomUUID()}`, work })
            const child = spawn(process.execPath, [join(import.meta.dirname, "jobs-closing.process.ts"), settings], { stdio: ["pipe", "pipe", "inherit"] })
            try {
                const gone = once(child, "exit")
                await once(child.stdout, "data", { signal: AbortSignal.timeout(60_000) })
                if (work === "done") {
                    wire.cut()
                    // its clients have noticed and try again: one closed in the moment of the cut ends with its connection
                    await sleep(3000)
                }
                child.stdin.end()
                assert.ok(await within(30_000, gone), "it is still there")
                assert.equal(child.exitCode, 0)
            } finally {
                child.kill("SIGKILL")
            }
        })
    }

    const OBEYING: Readonly<Record<string, (signal: AbortSignal) => Promise<void>>> = {
        "stops halfway and returns": () => Promise.resolve(),
        "throws the abort of a library": (signal) => Promise.reject(new Error("Request was aborted.", { cause: signal.reason })),
    }
    for (const [name, end] of Object.entries(OBEYING)) {
        void it(`a handler that obeys the signal of its closing process and ${name}: the next process does the job, and nobody is told`, async () => {
            const store = await world.store()
            const input = { prefix: `proof-${randomUUID()}`, worker: { leaseMs: 3000 } }
            let began = false
            const first = await appOf(store, input).runs(definitionOf("cut"), async (_job, signal) => {
                began = true
                await new Promise((resolve) => { signal.addEventListener("abort", resolve) })
                await end(signal)
            }).start()
            await first.write("cut", {})
            await until("the job runs", () => began)
            await first.stop()
            await until("the handler is through", () => first.logged(JOBS_LOG_EVENTS.FencedOut))
            assert.equal(await statusOf(store, "cut"), "running", "nobody has ended the job")
            let whole = 0
            const second = await appOf(store, input).runs(definitionOf("cut"), () => { whole += 1; return Promise.resolve() }).start()
            await until("the next process has done it", async () => (await statusOf(store, "cut")) === "done", 120_000)
            assert.deepEqual([whole, first.alerts, second.alerts], [1, [], []])
        })
    }

    for (const end of ["returns", "throws"] as const) {
        void it(`a handler that wakes up after its process let go and ${end} changes nothing of the job another worker has`, async () => {
            const store = await world.store()
            const first = appOf(store, { worker: { leaseMs: 3000 } })
            let wake = (): void => undefined
            const woken = new Promise<void>((resolve) => { wake = resolve })
            const refused: string[] = []
            const given: { signal?: AbortSignal } = {}
            first.runs(definitionOf("slow"), async (job, signal) => {
                given.signal = signal
                await woken
                const write = { jobId: job.jobId, expectedFencingToken: job.fencingToken }
                const late: Readonly<Record<string, () => Promise<unknown>>> = {
                    step: () => claims.advance({ ...write, step: "late" }),
                    write: () => claims.withFence(write, (tx) => second.outbox.write(tx, "late", {}, { correlationId: "proof" })),
                    end: () => claims.finish(write, (tx) => second.outbox.write(tx, "late", {}, { correlationId: "proof" })),
                }
                for (const [name, act] of Object.entries(late)) {
                    await act().catch((cause: unknown) => { if (cause instanceof JobsError && cause.code === JOBS_ERROR_CODES.FencedOut) refused.push(name) })
                }
                if (end === "throws") throw new Error("too late")
            })
            await first.start()
            const { claims } = first
            await first.write("slow", {})
            await until("the job runs", () => given.signal !== undefined)
            const second = await appOf(store, { queues: { only: ["none"] } }).start()
            assert.equal(given.signal?.aborted, false)
            await first.stop()
            assert.equal(given.signal.aborted, true, "the handler is told that its process let go")
            await until("the claim ran out, though the handler still runs", async () => (await store.admin(`select 1 from ${store.schema}.jobs where lease_expires_at < now()`)).length === 1)
            const taken = await claimOf(second, store, "slow")
            const rowOf = (): Promise<unknown[]> => store.admin(`select status, current_step, starts, fencing_token, failure_class, parked_at, finished_at from ${store.schema}.jobs where id = $1`, [taken.jobId])
            const before = await rowOf()
            wake()
            await until("the late end is refused", () => first.logged(JOBS_LOG_EVENTS.FencedOut))
            assert.deepEqual(refused, ["step", "write", "end"])
            assert.deepEqual(await rowOf(), before)
            assert.deepEqual([(await jobRows(store, "late")).length, (await store.admin(`select 1 from ${store.schema}.queue where queue = 'late'`)).length], [0, 0])
            assert.deepEqual([first.alerts, second.alerts], [[], []])
            await second.claims.complete({ jobId: taken.jobId, expectedFencingToken: taken.fencingToken })
            assert.equal(await statusOf(store, "slow"), "done")
        })
    }

    void it("a long job lives through more stops of its process than it has tries, for a stop gives the start back", async () => {
        const store = await world.store()
        const input = { prefix: `proof-${randomUUID()}`, worker: { leaseMs: 3000 } }
        const startsOf = async (): Promise<unknown[]> => (await store.admin<{ readonly status: string; readonly starts: number }>(`select status, starts from ${store.schema}.jobs where kind = 'long'`)).map(({ status, starts }) => [status, starts])
        const STOPS = 6
        assert.ok(STOPS > JOB_LADDERS.background.starts)
        let runs = 0
        const alerts: unknown[] = []
        for (let stop = 1; stop <= STOPS; stop += 1) {
            const app = await appOf(store, input).runs(definitionOf("long"), async (_job, signal) => {
                runs += 1
                await new Promise((resolve) => { signal.addEventListener("abort", resolve) })
            }).start()
            if (stop === 1) await app.write("long", {})
            await until("the job runs", () => runs === stop, 60_000)
            await app.stop()
            assert.deepEqual(await startsOf(), [["running", 0]], `stop ${String(stop)}`)
            alerts.push(...app.alerts)
        }
        const last = await appOf(store, input).runs(definitionOf("long"), () => { runs += 1; return Promise.resolve() }).start()
        await until("the job is done", async () => (await statusOf(store, "long")) === "done", 60_000)
        assert.deepEqual([runs, alerts, last.alerts], [STOPS + 1, [], []])
    })

    void it("a stop gives a start back for the first claims of a job only, and one set aside after it was let go is no resumed one", async () => {
        const store = await world.store()
        const app = await appOf(store, { queues: { only: ["none"] }, worker: { leaseMs: 1 } }).start()
        await app.write("mail", {})
        const starts: number[] = []
        const held: { job?: ClaimedJob } = {}
        for (let claim = 1; claim <= LET_GO_TOKENS_MAX + 2; claim += 1) {
            held.job = await claimOf(app, store, "mail")
            const write = { jobId: held.job.jobId, expectedFencingToken: held.job.fencingToken }
            await app.claims.letGo(write)
            // of an older start, which is not the job's any more
            await app.claims.letGo({ ...write, expectedFencingToken: write.expectedFencingToken - 1 })
            starts.push(((await store.admin<{ readonly starts: number }>(`select starts from ${store.schema}.jobs where kind = 'mail'`))[0]?.starts) ?? -1)
            await sleep(5)
        }
        assert.deepEqual(starts, [...Array.from({ length: LET_GO_TOKENS_MAX - 1 }, () => 0), 1, 2, 3])
        await app.write("other", {})
        const other = await claimOf(app, store, "other")
        const write = { jobId: other.jobId, expectedFencingToken: other.fencingToken }
        await app.claims.letGo(write)
        await app.claims.park({ ...write, failureClass: "transient", reason: "away", build: "an older one" })
        const [row] = await store.admin<{ readonly id: string }>(`select id from ${store.schema}.queue where queue = 'other'`)
        const again = await app.claims.claim({ kind: "other", job: "other", jobKey: row?.id ?? "", workspaceId: null, workspaceLimit: null, personOnly: false, correlationId: "proof", payload: {} })
        assert.equal(again.state, "unalerted", "it is set aside and nobody was told")
        assert.deepEqual((await app.claims.resume({ parkedBefore: "build-1" })).map(({ jobId }) => jobId), [other.jobId])
    })

    void it("a worker that lost its job takes back its own intent and not that of the next one", async () => {
        const store = await world.store()
        const effect = { name: "send", settle: "confirm" } as const
        const app = await appOf(store, { queues: { only: ["none"] }, worker: { leaseMs: 300 } }).runs(definitionOf("mail", { effects: [effect] }), () => Promise.resolve()).start()
        await app.write("mail", {})
        const sent: string[] = []
        const confirm = (): Promise<string | null> => Promise.resolve(sent[0] ?? null)
        const key = app.claims.effectKey(await claimOf(app, store, "mail"), "send")
        const slow = app.effects.once(key, effect, { act: async () => { await sleep(1500); throw Object.assign(new Error("refused by the provider"), { notMade: true }) }, confirm }).catch(() => undefined)
        await sleep(600)
        await claimOf(app, store, "mail")
        // the second worker acts and does not come to write the result before the first one fails
        const dying = app.effects.once(key, effect, { act: () => outsideCall(async () => { sent.push("second"); await sleep(3000); return "second" }), confirm })
        await slow
        await claimOf(app, store, "mail")
        await app.effects.once(key, effect, { act: () => outsideCall(() => { sent.push("third"); return Promise.resolve("third") }), confirm })
        await dying
        assert.deepEqual(sent, ["second"])
    })

    for (const how of ["answers too late", "breaks the connection"] as const) {
        for (const settle of ["person", "confirm"] as const) {
            void it(`a provider that took the request and ${how} is asked once, settled by ${settle}, also after the next build`, async () => {
                const store = await world.store()
                let sent = 0
                const provider = createServer((request, response) => {
                    sent += 1
                    if (how === "answers too late") setTimeout(() => { response.end("ok") }, 1500).unref()
                    else request.socket.destroy()
                })
                await new Promise<void>((resolve) => { provider.listen(0, "127.0.0.1", resolve) })
                provider.unref() // a red case ends the run all the same
                const url = `http://127.0.0.1:${String((provider.address() as AddressInfo).port)}`
                const act = () => outsideCall(async () => (await fetch(url, { method: "POST", signal: AbortSignal.timeout(400) })).text())
                const effect = { name: "charge", settle }
                const input = { prefix: `proof-${randomUUID()}` }
                const processOf = (build: string): JobsApp => {
                    const app = appOf(store, { ...input, worker: { build } })
                    return app.runs(definitionOf("charge", { effects: [effect] }), async (job) => {
                        await app.effects.once(app.claims.effectKey(job, "pay"), effect, { act, confirm: () => Promise.resolve(sent > 0 ? "ok" : null) })
                    })
                }
                const first = await processOf("build-1").start()
                await first.write("charge", {})
                await until("the first build is through with it", async () => ["done", "failed_awaiting_fix"].includes((await statusOf(store, "charge")) ?? ""), 60_000)
                // the read settles it on the next try of the ladder; without one it is a person's at once, and never a second request
                assert.deepEqual([await statusOf(store, "charge"), first.alerts.length, sent], settle === "confirm" ? ["done", 0, 1] : ["failed_awaiting_fix", 1, 1])
                await stopAll()
                const second = await processOf("build-2").start()
                if (settle === "confirm") await until("the read settled it", async () => (await statusOf(store, "charge")) === "done")
                else {
                    await sleep(3000)
                    assert.deepEqual([await statusOf(store, "charge"), second.alerts.length], ["failed_awaiting_fix", 0], "only a person takes it up")
                }
                assert.equal(sent, 1)
                if (settle === "person") {
                    await second.resumes.request((await jobRows(store, "charge"))[0]?.id)
                    await until("a person decided to act again", () => sent === 2)
                }
                provider.closeAllConnections()
                provider.close()
            })
        }
    }

    for (const settle of ["repeatable", "confirm", "person"] as const) {
        void it(`a provider nobody listens at for a moment is asked again by the ladder, settled by ${settle}, and nobody is bothered`, async () => {
            const store = await world.store()
            // a port that is free for certain: it was taken a moment ago
            const listen = (server: Server, port = 0): Promise<number> => new Promise((resolve) => { server.listen(port, "127.0.0.1", () => { resolve((server.address() as AddressInfo).port) }) })
            const taken = createServer()
            const port = await listen(taken)
            taken.close()
            let sent = 0
            const provider = createServer((_, response) => { sent += 1; response.end("ok") })
            const effect = { name: "charge", settle }
            const app = appOf(store)
            await app.runs(definitionOf("charge", { effects: [effect] }), async (job) => {
                await app.effects.once(app.claims.effectKey(job, "pay"), effect, { act: () => outsideCall(async () => (await fetch(`http://127.0.0.1:${String(port)}`, { method: "POST" })).text()), confirm: () => Promise.resolve(null) })
            }).start()
            await app.write("charge", {})
            await until("the first start failed", async () => ["failed", "failed_awaiting_fix"].includes((await statusOf(store, "charge")) ?? ""))
            assert.equal(await statusOf(store, "charge"), "failed", "it waits for its next try")
            await listen(provider, port)
            try {
                await until("the job is done", async () => (await statusOf(store, "charge")) === "done", 60_000)
                assert.deepEqual([sent, app.alerts.length], [1, 0])
            } finally {
                provider.closeAllConnections()
                provider.close()
            }
        })
    }

    void it("the refusal of a later try does not take back an intent whose first answer was lost", async () => {
        const store = await world.store()
        const effect = { name: "send", settle: "confirm" } as const
        const app = await appOf(store, { queues: { only: ["none"] } }).runs(definitionOf("mail", { effects: [effect] }), () => Promise.resolve()).start()
        await app.write("mail", {})
        const sent: string[] = []
        const confirm = (): Promise<string | null> => Promise.resolve(sent[0] ?? null)
        const key = app.claims.effectKey(await claimOf(app, store, "mail"), "send")
        await assert.rejects(app.effects.once(key, effect, { act: () => Promise.reject(new Error("timeout")), confirm }), /timeout/u)
        await assert.rejects(app.effects.once(key, effect, { act: () => Promise.reject(Object.assign(new Error("too many"), { notMade: true })), confirm }), /too many/u)
        sent.push("first") // the request of the first try arrives late
        assert.equal(await app.effects.once(key, effect, { act: () => outsideCall(() => { sent.push("third"); return Promise.resolve("third") }), confirm }), "first")
        assert.deepEqual(sent, ["first"])
    })

    for (const outer of ["withFence", "finish"] as const) {
        void it(`a fence opened inside ${outer} of the same job joins it, and what fails inside goes back alone`, async () => {
            const store = await world.store()
            await store.admin(`create table ${store.schema}.acts (what text); grant select, insert on ${store.schema}.acts to jobs_app`)
            const app = appOf(store).runs(definitionOf("nested"), async (job) => {
                const write = { jobId: job.jobId, expectedFencingToken: job.fencingToken }
                await app.claims[outer](write, async (tx) => {
                    await tx.query(`insert into ${store.schema}.acts values ('outer')`)
                    await app.claims.withFence(write, (inner) => inner.query(`insert into ${store.schema}.acts values ('inner')`))
                    await app.claims.withFence(write, async (inner) => {
                        await inner.query(`insert into ${store.schema}.acts values ('failed')`)
                        throw new Error("inner")
                    }).catch(() => undefined)
                    await assert.rejects(app.claims.withFence({ ...write, expectedFencingToken: job.fencingToken + 1 }, () => Promise.resolve()), /JOBS_FENCED_OUT/u)
                })
            })
            await app.start()
            await app.write("nested", {})
            await until("the job is done", async () => (await statusOf(store, "nested")) === "done", 10_000)
            assert.deepEqual((await store.admin<{ readonly what: string }>(`select what from ${store.schema}.acts order by what`)).map(({ what }) => what), ["inner", "outer"])
        })
    }

    describe("a fenced block inside another one, on the connections and savepoints of a real database", () => {
        const isCoded = (code: string) => (cause: unknown): boolean => cause instanceof JobsError && cause.code === code
        /** Two claimed jobs, and a table whose lines show what became of each block. A wait for a lock ends after a second, so that a block that waits for itself is seen. */
        const ground = async (): Promise<{ readonly app: JobsApp; readonly fences: readonly GuardedWrite[]; readonly write: (tx: EntityManager, what: string) => Promise<unknown>; readonly written: () => Promise<readonly string[]>; readonly open: () => Promise<number> }> => {
            const store = await world.store()
            await store.admin(`create table ${store.schema}.acts (what text); grant select, insert on ${store.schema}.acts to ${APP_ROLE}; alter role ${APP_ROLE} in database "${store.database}" set lock_timeout = '1s'`)
            // the connections opened before the setting do not have it
            await store.admin(`select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and usename = '${APP_ROLE}'`)
            await until("a new connection has it", async () => (await store.manager.query<{ readonly lock_timeout: string }[]>("show lock_timeout").catch(() => []))[0]?.lock_timeout === "1s")
            const app = await appOf(store, { queues: { only: ["none"] } }).runs(definitionOf("one"), () => Promise.resolve()).runs(definitionOf("two"), () => Promise.resolve()).start()
            const fences: GuardedWrite[] = []
            for (const queue of ["one", "two"]) {
                await app.write(queue, {})
                const { jobId, fencingToken } = await claimOf(app, store, queue)
                fences.push({ jobId, expectedFencingToken: fencingToken })
            }
            return {
                app,
                fences,
                write: (tx, what) => tx.query(`insert into ${store.schema}.acts values ('${what}')`),
                written: async () => (await store.admin<{ readonly what: string }>(`select what from ${store.schema}.acts order by what`)).map(({ what }) => what),
                // the relay of the app has short transactions of its own all the time
                open: async () => (await store.admin(`select 1 from pg_stat_activity where datname = current_database() and usename = '${APP_ROLE}' and state like 'idle in transaction%' and query not like '%"queue\\_%'`)).length,
            }
        }

        void it("joins the transaction of its job over a block of another job, by the scoped doors as well", async () => {
            const { app: { claims }, fences: [one, two], write, written } = await ground()
            assert.ok(one !== undefined && two !== undefined)
            await claims.fencedScope(one, () => claims.fenced(async (tx) => {
                await write(tx, "outer")
                await claims.withFence(two, async (other) => {
                    await write(other, "other")
                    await claims.fenced((inner) => write(inner, "inner"))
                    await claims.advance({ ...one, step: "two" })
                })
            }))
            assert.deepEqual(await written(), ["inner", "other", "outer"])
        })

        void it("rolls the outer one back with an error nobody catches", async () => {
            const { app: { claims }, fences: [one], write, written, open } = await ground()
            assert.ok(one !== undefined)
            await assert.rejects(claims.withFence(one, async (tx) => {
                await write(tx, "outer")
                await claims.withFence(one, async (inner) => { await write(inner, "lost"); throw new Error("inner") })
            }), /inner/u)
            await assert.rejects(claims.fencedScope(one, () => claims.fenced(async () => {
                await claims.finishScoped((inner) => write(inner, "next job"))
                await assert.rejects(claims.fenced(() => Promise.resolve()), isCoded(JOBS_ERROR_CODES.FencedOut), "the job is over")
                throw new Error("outer")
            })), /outer/u)
            assert.deepEqual([await written(), await open()], [[], 0])
            await claims.finish(one, (tx) => write(tx, "again"))
            assert.deepEqual(await written(), ["again"], "the end of the job was undone with the block")
        })

        void it("opened after a failed statement it leaves the outer transaction in place, so nothing is written outside of one", async () => {
            const { app: { claims }, fences: [one], write, written, open } = await ground()
            assert.ok(one !== undefined)
            await assert.rejects(claims.withFence(one, async (tx) => {
                await write(tx, "outer")
                await tx.query("select 1 / 0").catch(() => undefined)
                await claims.withFence(one, (inner) => write(inner, "inner")).catch(() => undefined)
                await write(tx, "after")
            }), /aborted/u)
            assert.deepEqual([await written(), await open()], [[], 0])
        })

        void it("is refused beside another one, whose writes stay", async () => {
            const { app: { claims }, fences: [one], write, written } = await ground()
            assert.ok(one !== undefined)
            await claims.withFence(one, async () => {
                const [first, second] = await Promise.allSettled([
                    claims.withFence(one, async (tx) => { await write(tx, "first"); await sleep(50) }),
                    claims.withFence(one, async (tx) => { await write(tx, "second"); await sleep(100); throw new Error("second") }),
                ])
                assert.equal(first.status, "fulfilled")
                assert.ok(second.status === "rejected" && isCoded(JOBS_ERROR_CODES.FenceParallel)(second.reason))
            })
            assert.deepEqual(await written(), ["first"])
        })

        void it("left behind by the outer work it leaves no transaction open, and one that starts later has its own", async () => {
            const { app: { claims }, fences: [one], write, written, open } = await ground()
            assert.ok(one !== undefined)
            const left: { work?: Promise<unknown> } = {}
            await assert.rejects(claims.withFence(one, async (tx) => {
                await write(tx, "outer")
                left.work = claims.withFence(one, async (inner) => { await sleep(100); await write(inner, "left") })
            }), isCoded(JOBS_ERROR_CODES.FenceParallel))
            await left.work
            assert.deepEqual([await written(), await open()], [[], 0])
            await claims.withFence(one, (tx) => { left.work = sleep(100).then(() => claims.withFence(one, (inner) => write(inner, "late"))); return write(tx, "outer") })
            await left.work
            assert.deepEqual(await written(), ["late", "outer"])
        })
    })

    void it("a job the new build resumes in a rollout is not set aside again by a process of the old one", async () => {
        const store = await world.store()
        const input = { prefix: `proof-${randomUUID()}`, clock: new ProofClock() }
        const old = await appOf(store, input).runs(definitionOf("work"), () => Promise.resolve()).start()
        await old.write("work", {}, { job: "new" })
        input.clock.pass(ROLLED_OUT)
        await until("it is set aside", async () => (await statusOf(store, "work")) === "failed_awaiting_fix", 40_000)
        await until("somebody is told", () => old.alerts.length === 1)
        const fresh = await appOf(store, { ...input, queues: { only: ["other"] }, worker: { build: "build-2" } }).runs(definitionOf("work", { name: "new" }), () => Promise.resolve()).start()
        await until("the old process hands it back", () => old.events.some(({ event, fields }) => event === QUEUE_LOG_EVENTS.Deferred && fields?.reason === "no-processor"))
        assert.deepEqual([old.alerts.length, fresh.alerts.length], [1, 0])
    })

    void it("no act is taken for another one", async () => {
        const store = await world.store()
        const definition = definitionOf("two", { effects: [{ name: "send", settle: "repeatable" }] })
        const app = await appOf(store, { queues: { only: ["none"] } }).runs(definition, () => Promise.resolve()).start()
        await app.write("two", {})
        const job = await claimOf(app, store, "two")
        const done: string[] = []
        for (const [step, part] of [["remind", "customer-2"], ["remind-customer", "2"], ["notify", "vip:1"], ["notify", "vip.1"], ["notify", "vip%3A1"]] as const)
            await actOf(app.claims, app.effects, job, step, definition, "send")(part, () => outsideCall(() => { done.push(part); return Promise.resolve(null) }))
        assert.equal(done.length, 5)
    })

    void it("the processes of a new build that start together count one resume", async () => {
        const store = await world.store()
        const input = { prefix: `proof-${randomUUID()}`, clock: new ProofClock() }
        await appOf(store, input).runs(definitionOf("deploy"), () => Promise.reject(new TypeError("broken"))).start().then((old) => old.write("deploy", {}))
        await until("the job is set aside", async () => (await statusOf(store, "deploy")) === "failed_awaiting_fix")
        await stopAll()
        await Promise.all(Array.from({ length: 4 }, () => appOf(store, { ...input, worker: { build: "build-2" } }).runs(definitionOf("deploy"), () => Promise.resolve()).start()))
        await until("it is done", async () => (await statusOf(store, "deploy")) === "done", 30_000)
        assert.equal((await jobRows(store, "deploy"))[0]?.resumes, 1)
    })

    void it("a schedule the new build no longer has stops, and nobody is told of a fault", async () => {
        const store = await world.store()
        const prefix = `proof-${randomUUID()}`
        const clock = new ProofClock()
        const old = await appOf(store, { prefix, queues: { schedulers: [{ queue: "daily", job: "old-report", id: "old-report", everyMs: 1000 }] } }).runs(definitionOf("daily", { name: "old-report" }), () => Promise.resolve()).start()
        await until("it has fired", async () => (await jobRows(store, "daily")).length > 0)
        await old.stop()
        const fresh = await appOf(store, { prefix, clock, worker: { build: "build-2" } }).runs(definitionOf("daily"), () => Promise.resolve()).start()
        await until("a tick waits for the old build", () => fresh.logged(QUEUE_LOG_EVENTS.Deferred))
        clock.pass(ROLLED_OUT)
        await until("the schedule is dropped", () => fresh.logged(QUEUE_LOG_EVENTS.SchedulerDropped), 30_000)
        const { client } = world.redis
        await until("Redis has it no more", async () => (await client.zcard(`${prefix}:${store.database}:${store.schema}:daily:repeat`)) === 0)
        assert.equal(fresh.alerts.length, 0)
    })

    void it("a job only the new build knows waits for it at a process of the old one", async () => {
        const store = await world.store()
        const prefix = `proof-${randomUUID()}`
        const clock = new ProofClock()
        const old = await appOf(store, { prefix, clock }).runs(definitionOf("work"), () => Promise.resolve()).start()
        await old.write("work", {}, { job: "new", notBefore: clock.now() })
        await until("the old process hands it back", () => old.events.some(({ event, fields }) => event === QUEUE_LOG_EVENTS.Deferred && fields?.reason === "no-processor"))
        await sleep(3000)
        assert.equal(old.events.filter(({ event }) => event === QUEUE_LOG_EVENTS.Deferred).length, 1, "it waits, and is not handed out again and again")
        assert.deepEqual([old.alerts.length, (await jobRows(store, "work")).length], [0, 0])
        await old.stop()
        await appOf(store, { prefix, clock, worker: { build: "build-2" } }).runs(definitionOf("work", { name: "new" }), () => Promise.resolve()).start()
        await until("the new one does it", async () => (await statusOf(store, "work")) === "done", 40_000)
    })

    void it("a role that may not call a function is refused at the start", async () => {
        const store = await world.store()
        await store.admin(`revoke execute on function ${store.schema}.job_heartbeat(uuid, bigint, timestamptz) from jobs_app`)
        const app = appOf(store).runs(definitionOf("grant"), () => Promise.resolve())
        await assert.rejects(app.start(), /JOBS_CONFIG_SCHEMA_OUTDATED|needs|version/u)
        assert.ok(app.events.some(({ cause }) => cause instanceof Error && cause.message.includes("job_heartbeat")))
        apps.clear()
    })

    void it("a restore closes a job only together with the item the app writes for its staff, and hands over what names it", async () => {
        const store = await world.store()
        const app = await appOf(store, { queues: { only: ["none"] } }).start()
        await store.admin(`create table ${store.schema}.staff_items (job_id uuid, line text); grant select, insert on ${store.schema}.staff_items to ${APP_ROLE}`)
        // an event says nothing to a person; the app knows whose it is
        await store.admin(`create or replace function ${store.schema}.job_belongs(p_queue varchar, p_job varchar, p_payload jsonb) returns jsonb language sql stable as $$ select jsonb_build_object('conversationId', 'talk-of-' || (p_payload ->> 'eventId')) $$`)
        await app.write("events", { eventId: "e-1", text: "a customer's words" }, { dedupeKey: "event:e-1" })
        await handedOver(store)
        await app.write("events", { eventId: "e-2" }, { dedupeKey: "event:e-2", notBefore: new Date(Date.now() + 3_600_000) })
        const staffSee = async (jobs: readonly ClosedJob[], tx: EntityManager): Promise<void> => {
            for (const job of jobs) await tx.query(`insert into ${store.schema}.staff_items values ($1, $2)`, [job.id, JSON.stringify([job.queue, job.job, job.dedupeKey, job.belongs])])
        }
        const itemsOf = async (): Promise<unknown[]> => (await store.admin<{ readonly line: string }>(`select line from ${store.schema}.staff_items`)).map(({ line }) => JSON.parse(line) as unknown)
        await assert.rejects(app.closure.closeSent(async (jobs, tx) => { await staffSee(jobs, tx); throw new Error("it died before the commit") }), /it died/u)
        assert.deepEqual([await itemsOf(), (await app.states.byDedupeKey("event:e-1"))?.state], [[], "queued"], "neither the item nor the closing")
        assert.equal(await app.closure.closeSent(staffSee), 1)
        assert.deepEqual(await itemsOf(), [["events", "events", "event:e-1", { eventId: "e-1", conversationId: "talk-of-e-1" }]])
        assert.deepEqual([(await app.states.byDedupeKey("event:e-1"))?.state, (await app.states.byDedupeKey("event:e-2"))?.state], ["closed", "queued"], "what was not handed over runs by itself")
        assert.equal(await app.closure.closeSent(staffSee), 0, "told once")
    })

    void describe("the command after a restore, as a client of its own", () => {
        /** Three jobs that were handed over, a table for the items of the staff, and the worker stopped as the step asks. */
        const restored = async (): Promise<ProofStore> => {
            const store = await world.store()
            await store.admin(`create table ${store.schema}.staff_items (job_id uuid, line text); grant select, insert on ${store.schema}.staff_items to ${APP_ROLE}`)
            const app = await appOf(store, { queues: { only: ["none"] } }).start()
            for (const name of ["1", "2", "3"]) await app.write("mail", { orderId: name }, { dedupeKey: `mail:${name}` })
            await handedOver(store)
            await app.stop()
            return store
        }
        /** What the command does: a client registration with the provider of the app, in this process, which writes its lines to `lines`. */
        const command = async (store: ProofStore, lines: string[], closedJobs?: ClosedJobItems): Promise<void> => {
            const app = await appOf(store, closedJobs === undefined ? {} : { closedJobs }).start("client")
            await app.closure.closeSentInto({ write: (line) => lines.push(line) }).finally(() => app.stop())
        }
        const itemFor = (store: ProofStore, job: ClosedJob, tx: EntityManager): Promise<unknown> => tx.query(`insert into ${store.schema}.staff_items values ($1, $2)`, [job.id, job.dedupeKey])
        const itemsForAll = (store: ProofStore): ClosedJobItems => ({ write: async (jobs, tx) => { for (const job of jobs) await itemFor(store, job, tx) } })
        /** Each job with whether it is closed, how many items it has, and whether one transaction wrote both. */
        const standing = async (store: ProofStore): Promise<unknown[]> =>
            (await store.admin<{ readonly key: string; readonly closed: boolean; readonly items: number; readonly together: boolean | null }>(
                `select q.dedupe_key as key, q.ended_at is not null as closed, count(s.job_id)::int as items, bool_and(s.xmin = q.xmin) as together
                   from ${store.schema}.queue as q left join ${store.schema}.staff_items as s on s.job_id = q.id group by q.id, q.dedupe_key, q.ended_at order by 1`,
            )).map(({ key, closed, items, together }) => [key, closed, items, together])
        const open = [["mail:1", false, 0, null], ["mail:2", false, 0, null], ["mail:3", false, 0, null]]
        const told = [["mail:1", true, 1, true], ["mail:2", true, 1, true], ["mail:3", true, 1, true]]

        void it("fails and closes no job while the app names nobody who tells its staff", async () => {
            const store = await restored()
            const lines: string[] = []
            await assert.rejects(command(store, lines), (error) => error instanceof JobsError && error.code === JOBS_ERROR_CODES.ClosedJobsUntold)
            assert.deepEqual([await standing(store), lines], [open, []])
        })

        void it("closes each job in the one transaction that writes its item", async () => {
            const store = await restored()
            const lines: string[] = []
            await command(store, lines, itemsForAll(store))
            assert.deepEqual(await standing(store), told)
            assert.deepEqual([lines.filter((line) => line.startsWith("closed-job ")).length, lines.at(-1)], [3, "closed-jobs-done 3\n"])
        })

        void it("closes none of them when the item of the second fails, and a second run tells of each once", async () => {
            const store = await restored()
            const lines: string[] = []
            let written = 0
            const failing: ClosedJobItems = {
                write: async (jobs, tx) => {
                    for (const job of jobs) {
                        await itemFor(store, job, tx)
                        written += 1
                        if (written === 2) throw new Error("the second item failed")
                    }
                },
            }
            await assert.rejects(command(store, lines, failing), /the second item failed/u)
            assert.deepEqual([written, await standing(store), lines], [2, open, []], "all or nothing: the first is open again and has no item")
            await command(store, lines, itemsForAll(store))
            assert.deepEqual(await standing(store), told)
            await command(store, lines, itemsForAll(store))
            assert.deepEqual([await standing(store), lines.at(-1)], [told, "closed-jobs-done 0\n"], "a third run finds nothing")
        })
    })

    void it("a job a restore closed runs again at a person's word, by its own id and by that of its row", async () => {
        const store = await world.store()
        const input = { prefix: `proof-${randomUUID()}` }
        let runs = 0
        const app = await appOf(store, { ...input, worker: { leaseMs: 60_000 } }).runs(definitionOf("closed"), () => { runs += 1; return runs === 1 ? new Promise(() => undefined) : Promise.resolve() }).start()
        await app.write("closed", {}, { dedupeKey: "closed:1" })
        await until("it runs", () => runs === 1)
        await handedOver(store)
        await store.admin(`select * from ${store.schema}.queue_close_sent(now())`)
        await app.resumes.request((await jobRows(store, "closed"))[0]?.id)
        await until("it is done", async () => (await app.states.byDedupeKey("closed:1"))?.state === "done")
        await store.admin(`insert into ${store.schema}.queue (queue, job, payload, created_at, correlation_id, not_before, sent_at, ended_at, dedupe_key) values ('closed', 'closed', '{}', now(), 'proof', now(), now(), now(), 'closed:2')`)
        const [row] = await store.admin<{ readonly id: string }>(`select id from ${store.schema}.queue where dedupe_key = 'closed:2'`)
        await app.resumes.request(row?.id)
        await until("the one that never started is done as well", async () => (await app.states.byDedupeKey("closed:2"))?.state === "done")
    })
})
