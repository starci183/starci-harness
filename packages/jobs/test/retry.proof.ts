import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, afterEach, before, beforeEach, describe, it } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import type { EntityManager, QueryRunner } from "typeorm"
import { actOf, JOBS_ERROR_CODES, JOBS_LOG_EVENTS, JobsError, notMade, outsideCall } from "../src/index.ts"
import type { ClaimedJob, JobDefinition, JobRetryAnswer, JobRetryOutcome } from "../src/index.ts"
import { underClaim } from "../src/jobs/claim.scope.ts"
import { LET_GO_TOKENS_MAX, RESUME_SWEEP_MAX } from "../src/jobs/jobs.claims.ts"
import { definitionOf } from "./jobs-declarations.ts"
import { jobRows, JobsApp } from "./jobs-app.ts"
import type { JobsAppInput } from "./jobs-app.ts"
import { openRows, ProofClock } from "./queue-app.ts"
import { startWorld, until } from "./world.ts"
import type { ProofStore, ProofWorld } from "./world.ts"

const KEY = { dedupeKey: "mail:1" }
const PAYLOAD = { mail: "1" }

/** A job whose failure a person sees: it sends one mail, and nobody but a person starts it again. */
const MAIL: JobDefinition<object> = definitionOf("mail", { resume: "person", effects: [{ name: "send", settle: "person" }] })

const refused = (more: object = {}): Error => notMade(Object.assign(new Error("the other side refuses"), more))
const PASSING = { failureClass: "transient" }

const codeOf = async (attempt: Promise<unknown>): Promise<string | undefined> => {
    const cause: unknown = await attempt.then(() => undefined, (error: unknown) => error)
    return cause instanceof JobsError ? cause.code : undefined
}

void describe("a person starts a stopped job again, on a real Postgres and Redis", () => {
    let world: ProofWorld
    let store: ProofStore
    let clock: ProofClock
    let prefix: string
    /** The keys the other side was asked under, and what it does with the next requests; it takes one when nothing is said. */
    let asked: string[]
    let answers: (() => Promise<string>)[]
    /** What the step read of its act, for each start that came past it. */
    let read: (string | null)[]
    const apps: JobsApp[] = []
    const runners: QueryRunner[] = []

    const app = (settings: Partial<JobsAppInput> = {}): JobsApp => {
        const made = new JobsApp({ manager: store.manager, schema: store.schema, redis: world.redis, prefix, clock, ...settings })
        apps.push(made)
        return made
    }
    const request = (key: string): Promise<string> => {
        asked.push(key)
        return answers.shift()?.() ?? Promise.resolve("sent")
    }
    const mailer = (settings: Partial<JobsAppInput> = {}, definition: JobDefinition<object> = MAIL): JobsApp => {
        const made = app(settings)
        return made.runs(definition, async (job) => {
            read.push(await actOf(made.claims, made.effects, job, "send", definition, "send")("1", (key) => outsideCall(() => request(key)), () => "said"))
        })
    }
    const row = async (queue = "mail"): Promise<{ readonly id: string; readonly status: string; readonly starts: number; readonly resumes: number; readonly token: number } | undefined> => (await jobRows(store, queue))[0]
    const stopped = async (by: JobsApp, queue = "mail"): Promise<void> => {
        await until("the job is stopped, and somebody was told", async () => (await row(queue))?.status === "failed_awaiting_fix" && ((await row(queue))?.starts ?? 0) > 0 && by.parked.length > 0 && (await openRows(store)) === 0, 60_000)
    }
    const isDone = (queue = "mail"): Promise<void> => until("the job is done", async () => (await row(queue))?.status === "done" && (await openRows(store)) === 0, 60_000)
    const press = (by: JobsApp, outcome?: JobRetryOutcome): Promise<JobRetryAnswer> => store.manager.transaction((tx) => by.retries.retry(tx, MAIL, PAYLOAD, { by: "anna", outcome }))
    /** A transaction the proof ends itself. */
    const begun = async (): Promise<QueryRunner> => {
        const runner = store.manager.connection.createQueryRunner()
        runners.push(runner)
        await runner.startTransaction()
        return runner
    }
    const within = (runner: QueryRunner, by: JobsApp): Promise<JobRetryAnswer> => by.retries.retry(runner.manager, MAIL, PAYLOAD, { by: "ben" })
    const waitsForALock = (): Promise<void> => until("the other one waits", async () => (await store.admin("select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'")).length === 1)
    const idOf = async (queue: string): Promise<string> => (await store.admin<{ readonly id: string }>(`select id from ${store.schema}.queue where queue = $1`, [queue]))[0]?.id ?? ""
    /** Claims as a worker does that got the delivery of this resume. */
    const claimed = async (by: JobsApp, queue: string, resumeCount: number, personOnly = false): Promise<ClaimedJob | string> => {
        const answer = await by.claims.claim({ kind: queue, job: queue, jobKey: await idOf(queue), workspaceId: null, workspaceLimit: null, personOnly, correlationId: "proof", payload: PAYLOAD, resumeCount })
        return answer.state === "claimed" ? answer.job : answer.state
    }
    const claimOf = async (by: JobsApp, queue: string, resumeCount: number, personOnly = false): Promise<ClaimedJob> => {
        const job = await claimed(by, queue, resumeCount, personOnly)
        return typeof job === "string" ? assert.fail(`not claimed: ${job}`) : job
    }
    const writeOf = (job: ClaimedJob): { readonly jobId: string; readonly expectedFencingToken: number } => ({ jobId: job.jobId, expectedFencingToken: job.fencingToken })
    const park = async (by: JobsApp, queue: string, resumeCount: number, failureClass: "transient" | "code", personOnly = false): Promise<void> => {
        await by.claims.park({ ...writeOf(await claimOf(by, queue, resumeCount, personOnly)), failureClass, reason: "stopped", build: "build-1" })
    }

    before(async () => { world = await startWorld() }, { timeout: 180_000 })
    after(async () => { await world.stop() })
    beforeEach(async () => {
        store = await world.store()
        clock = new ProofClock()
        prefix = `proof-${randomUUID()}`
        asked = []
        answers = []
        read = []
    })
    afterEach(async () => {
        for (const runner of runners.splice(0)) {
            if (runner.isTransactionActive) await runner.rollbackTransaction()
            if (!runner.isReleased) await runner.release()
        }
        for (const running of apps.splice(0)) await running.stop()
        await store.close()
    })

    void it("an act that was refused is made again, under a key the other side has not seen, and the row keeps who pressed", async () => {
        answers = [() => Promise.reject(refused())]
        const worker = await mailer().start()
        await worker.write("mail", PAYLOAD, KEY)
        await stopped(worker)
        assert.deepEqual(worker.parked.map(({ waitsFor, triedAgain }) => ({ waitsFor, triedAgain })), [{ waitsFor: "person", triedAgain: false }])
        assert.equal(await press(worker), "started")
        await isDone()
        assert.equal(new Set(asked).size, 2)
        assert.deepEqual([asked.length, read], [2, ["sent"]])
        assert.deepEqual(await store.admin(`select retried_by, retried_at is not null as at from ${store.schema}.queue where queue = 'mail'`), [{ retried_by: "anna", at: true }])
        assert.equal(await press(worker), "done")
        await sleep(500)
        assert.equal(asked.length, 2, "a press on a job that is done acts no more")
    })

    void it("an act that was made is not made again when a later one failed", async () => {
        const definition = definitionOf("mail", { resume: "person", effects: [{ name: "send", settle: "person" }] })
        const worker = app()
        let broken = true
        await worker.runs(definition, async (job) => {
            const act = actOf(worker.claims, worker.effects, job, "send", definition, "send")
            for (const part of ["a", "b"]) await act(part, (key) => outsideCall(() => (part === "b" && broken ? Promise.reject(refused()) : request(key))))
        }).start()
        await worker.write("mail", PAYLOAD, KEY)
        await stopped(worker)
        broken = false
        assert.equal(await press(worker), "started")
        await isDone()
        assert.deepEqual(asked.map((key) => key.split(":")[2]), ["a", "b"])
    })

    void it("five presses at once start the job once", async () => {
        answers = [() => Promise.reject(refused())]
        const worker = await mailer().start()
        await worker.write("mail", PAYLOAD, KEY)
        await stopped(worker)
        const given = await Promise.all(Array.from({ length: 5 }, () => press(worker)))
        assert.equal(given.filter((answer) => answer === "started").length, 1, given.join())
        await isDone()
        assert.deepEqual([asked.length, (await row())?.resumes], [2, 1])
    })

    for (const [end, second] of [["is committed", "running"], ["is rolled back", "started"]] as const) {
        void it(`a second press waits for the first one, and answers ${second} when that ${end}`, async () => {
            answers = [() => Promise.reject(refused())]
            const worker = await mailer().start()
            await worker.write("mail", PAYLOAD, KEY)
            await stopped(worker)
            const first = await begun()
            assert.equal(await within(first, worker), "started")
            const waiting = press(worker)
            await waitsForALock()
            await (end === "is committed" ? first.commitTransaction() : first.rollbackTransaction())
            assert.equal(await waiting, second)
            await isDone()
            assert.deepEqual([asked.length, (await row())?.resumes], [2, 1])
        })
    }

    void it("a transaction that is rolled back has started nothing, and the act stays unasked", async () => {
        answers = [() => Promise.reject(new Error("timeout"))]
        const worker = await mailer().start()
        await worker.write("mail", PAYLOAD, KEY)
        await stopped(worker)
        const before = await row()
        const attempt = store.manager.transaction(async (tx) => {
            assert.equal(await worker.retries.retry(tx, MAIL, PAYLOAD, { by: "anna", outcome: "notMade" }), "started")
            throw new Error("the app changes its mind")
        })
        await assert.rejects(attempt, /changes its mind/u)
        await sleep(1000)
        assert.deepEqual([await row(), asked.length, await openRows(store)], [before, 1, 0])
        assert.equal(await press(worker), "needs-outcome", "the act is still one nobody knows of")
    })

    void it("an act whose answer was lost is asked for first; one that was not made is made again under a new key", async () => {
        answers = [() => Promise.reject(new Error("timeout"))]
        const worker = await mailer().start()
        await worker.write("mail", PAYLOAD, KEY)
        await stopped(worker)
        assert.deepEqual(worker.parked.map(({ waitsFor }) => waitsFor), ["outcome"])
        assert.equal(await press(worker), "needs-outcome")
        assert.equal((await row())?.status, "failed_awaiting_fix")
        assert.equal(await press(worker, "notMade"), "started")
        await isDone()
        assert.deepEqual([asked.length, new Set(asked).size, read], [2, 2, ["sent"]])
    })

    void it("an act a person says was made is not made again, and the step reads what the app gives for the lost answer", async () => {
        answers = [() => Promise.reject(new Error("timeout"))]
        const worker = await mailer().start()
        await worker.write("mail", PAYLOAD, KEY)
        await stopped(worker)
        assert.equal(await press(worker, "made"), "started")
        await isDone()
        assert.deepEqual([asked.length, read], [1, ["said"]])
        assert.deepEqual(await store.admin(`select said_by from ${store.schema}.job_effects`), [{ said_by: "anna" }])
    })

    void it("a word that an act was made starts nothing when no act is lost any more", async () => {
        answers = [() => Promise.reject(refused())]
        const worker = await mailer().start()
        await worker.write("mail", PAYLOAD, KEY)
        await stopped(worker)
        assert.equal(await press(worker, "made"), "no-lost-act")
        assert.deepEqual([(await row())?.resumes, await openRows(store)], [0, 0])
    })

    void it("a superseded worker cannot fill even an empty receipt, or overwrite its successor in the same round", async () => {
        const worker = await app({ queues: { only: ["none"] }, worker: { leaseMs: 300 } }).runs(MAIL, () => Promise.resolve()).start()
        await worker.write("mail", PAYLOAD, KEY)
        const old = await claimOf(worker, "mail", 0)
        const key = (part: string) => worker.claims.effectKey(old, "send", part)
        const run = (job: ClaimedJob, part: string, act: () => Promise<string>) => underClaim({ jobId: job.jobId, token: job.fencingToken }, () =>
            worker.effects.once(key(part), { name: "send", settle: "repeatable" }, { act: () => outsideCall(act) }))
        const pending = new Map<string, (value: string) => void>()
        const slow = (part: string) => codeOf(run(old, part, () => new Promise<string>((resolve) => { pending.set(part, resolve) })))
        const first = slow("first")
        const last = slow("last")
        await until("both acts have begun", () => pending.size === 2)
        clock.pass(1000)
        const next = await claimOf(worker, "mail", 0)
        assert.equal(next.jobId, old.jobId)
        assert.ok(next.fencingToken > old.fencingToken)
        pending.get("first")?.("late")
        assert.equal(await first, JOBS_ERROR_CODES.FencedOut)
        const fresh = () => Promise.resolve("current")
        assert.equal(await run(next, "first", fresh), "current")
        assert.equal(await run(next, "last", fresh), "current")
        await worker.claims.complete(writeOf(next))
        pending.get("last")?.("late")
        assert.equal(await last, JOBS_ERROR_CODES.FencedOut)
        assert.equal(await run(next, "last", () => Promise.reject(new Error("acted twice"))), "current")
    })

    void it("an inline receipt survives the same answer after commit, a conflicting answer and a call from an older package", async () => {
        const worker = await app({ queues: { only: ["none"] } }).runs(MAIL, () => Promise.resolve()).start()
        await worker.write("mail", PAYLOAD, KEY)
        const job = await claimOf(worker, "mail", 0)
        const key = worker.claims.effectKey(job, "send")
        const effect = { name: "send", settle: "repeatable" } as const
        const when = () => store.manager.query<{ readonly stamp: string }[]>(`select settled_at::text as stamp from ${store.schema}.job_effects where key = $1`, [key])
        let stamp: { readonly stamp: string }[] = []
        await underClaim({ jobId: job.jobId, token: job.fencingToken }, async () => {
            const reply = await worker.effects.once(key, effect, { act: () => outsideCall(async () => {
                await store.manager.transaction((tx) => worker.effects.settleIn(tx, key, true))
                stamp = await when()
                assert.equal(stamp.length, 1)
                clock.pass(1000)
                await worker.claims.complete(writeOf(job))
                return true
            }) })
            assert.equal(reply, true)
            const conflict = store.manager.transaction((tx) => worker.effects.settleIn(tx, key, false))
            assert.equal(await codeOf(conflict), JOBS_ERROR_CODES.FencedOut)
            await store.manager.query(`select ${store.schema}.job_effect_settle($1, 'false', null, now())`, [key])
            assert.deepEqual(await when(), stamp)
            assert.equal(await worker.effects.once(key, effect, { act: () => outsideCall(() => Promise.reject(new Error("acted twice"))) }), true)
        })
    })

    void it("a late refusal cannot erase the unresolved intent another worker has left for a person", async () => {
        const worker = await app({ queues: { only: ["none"] }, worker: { leaseMs: 300 } }).runs(MAIL, () => Promise.resolve()).start()
        await worker.write("mail", PAYLOAD, KEY)
        const old = await claimOf(worker, "mail", 0, true)
        const key = worker.claims.effectKey(old, "send")
        const run = (job: ClaimedJob, act: () => Promise<string>) => underClaim({ jobId: job.jobId, token: job.fencingToken }, () =>
            worker.effects.once(key, { name: "send", settle: "person" }, { act: () => outsideCall(act) }))
        let rejectLate: (() => void) | undefined
        const first = assert.rejects(run(old, () => new Promise<string>((_resolve, reject) => {
            rejectLate = () => { reject(refused()) }
        })), /other side refuses/u)
        await until("the first worker has opened an intent", () => rejectLate !== undefined)
        clock.pass(1000)
        const next = await claimOf(worker, "mail", 0, true)
        let sends = 0
        const send = () => { sends += 1; return Promise.resolve("sent") }
        assert.equal(await codeOf(run(next, send)), JOBS_ERROR_CODES.EffectOutcomeUnknown)
        rejectLate?.()
        await first
        assert.equal(await codeOf(run(next, send)), JOBS_ERROR_CODES.EffectOutcomeUnknown)
        assert.equal(sends, 0)
    })

    void it("a worker from before the press can neither act, nor keep its late answer, nor settle the job, nor tell of it", async () => {
        const worker = await app({ queues: { only: ["none"] }, worker: { leaseMs: 300 } }).runs(MAIL, () => Promise.resolve()).start()
        await worker.write("mail", PAYLOAD, KEY)
        const effect = { name: "send", settle: "person" } as const
        const old = await claimOf(worker, "mail", 0, true)
        const key = worker.claims.effectKey(old, "send")
        const late: { answer: (value: string) => void } = { answer: () => undefined }
        const slow = codeOf(underClaim({ jobId: old.jobId, token: old.fencingToken }, () =>
            worker.effects.once(key, effect, { act: () => outsideCall(() => new Promise<string>((resolve) => { late.answer = resolve })) })))
        await sleep(600)
        // its claim ran out: the next worker finds an act nobody knows of and stops the job
        const next = await claimOf(worker, "mail", 0, true)
        const under = <T>(job: ClaimedJob, name: string, act: () => Promise<T>): Promise<T> => underClaim({ jobId: job.jobId, token: job.fencingToken }, () => worker.effects.once(worker.claims.effectKey(job, name), effect, { act: () => outsideCall(act) }))
        assert.equal(await codeOf(under(next, "send", () => request("never"))), JOBS_ERROR_CODES.EffectOutcomeUnknown)
        await worker.claims.park({ ...writeOf(next), failureClass: "input", reason: JOBS_ERROR_CODES.EffectOutcomeUnknown, build: "build-1" })
        assert.equal(await press(worker, "notMade"), "started")

        late.answer("the late one")
        assert.equal(await slow, JOBS_ERROR_CODES.FencedOut)
        assert.ok(worker.logged(JOBS_LOG_EVENTS.ActAnsweredLate))
        for (const job of [old, next]) {
            assert.equal(await codeOf(under(job, "another", () => request("never"))), JOBS_ERROR_CODES.FencedOut, "it acts no more")
            assert.equal(await codeOf(worker.claims.complete(writeOf(job))), JOBS_ERROR_CODES.FencedOut)
            assert.equal(await codeOf(worker.claims.park({ ...writeOf(job), failureClass: "code", reason: "late", build: "build-1" })), JOBS_ERROR_CODES.FencedOut)
        }
        await worker.claims.alerted(next.jobId, next.resumeCount)
        assert.deepEqual(await store.admin(`select alerted_at from ${store.schema}.jobs where kind = 'mail'`), [{ alerted_at: null }], "the next stop of the job is told of")
        const now = await claimOf(worker, "mail", 1, true)
        assert.equal(await under(now, "send", () => request("now")), "sent")
        assert.deepEqual(asked, ["now"])
    })

    void it("a delivery whose alert could not be raised is on its way when a person presses: one more act, and nobody is told", async () => {
        answers = [() => Promise.reject(refused())]
        const worker = await mailer({ alertFailures: 1 }).start()
        await worker.write("mail", PAYLOAD, KEY)
        await until("the alert failed", () => worker.logged(JOBS_LOG_EVENTS.AlertFailed))
        assert.equal(await press(worker), "started")
        await isDone()
        // the old delivery waits 30 to 60 seconds
        await until("the broker has nothing left of the job", async () => (await world.redis.client.keys(`*${prefix}*mail:*delayed`)).length === 0, 90_000)
        await sleep(1000)
        assert.deepEqual([asked.length, worker.alerts.length, (await row())?.status], [2, 0, "done"])
    })

    void it("a press between two tries starts the job now, with its whole ladder, and the delivery of the next try finds itself outdated", async () => {
        answers = [1, 2, 3].map(() => () => Promise.reject(refused(PASSING)))
        const worker = await mailer().start()
        await worker.write("mail", PAYLOAD, KEY)
        await until("the third try failed", async () => (await row())?.status === "failed" && (await row())?.starts === 3, 60_000)
        const pressed = Date.now()
        assert.equal(await press(worker), "started")
        assert.equal(await claimed(worker, "mail", 0), "over", "the old delivery comes first")
        await isDone()
        assert.ok(Date.now() - pressed < 10_000, "it did not wait for the pause of twenty seconds")
        assert.equal((await row())?.starts, 1)
        await until("the old delivery came for its fourth try", async () => (await world.redis.client.keys(`*${prefix}*mail:*delayed`)).length === 0, 60_000)
        await sleep(1000)
        assert.deepEqual([asked.length, read, worker.alerts.length, (await row())?.token], [4, ["sent"], 0, 4])
    })

    void it("a job a worker holds is left to it; one whose worker died is started at once", async () => {
        const worker = await app({ queues: { only: ["none"] } }).runs(MAIL, () => Promise.resolve()).start()
        await worker.write("mail", PAYLOAD, KEY)
        assert.equal(await press(worker), "running", "it waits for its first turn")
        const dead = await claimOf(worker, "mail", 0)
        assert.equal(await press(worker), "running")
        clock.pass(61_000)
        assert.equal(await press(worker), "started")
        assert.equal(await worker.claims.heartbeat(writeOf(dead)), false)
        assert.equal(await claimed(worker, "mail", 0), "over")
        assert.equal((await claimOf(worker, "mail", 1)).attempt, 1)
    })

    void it("neither a new build nor its sweep hands back what waits for a person, and the press still works", async () => {
        answers = [() => Promise.reject(refused(PASSING)), () => Promise.reject(refused(PASSING)), () => Promise.reject(refused(PASSING)), () => Promise.reject(refused(PASSING))]
        const first = await mailer().start()
        await first.write("mail", PAYLOAD, KEY)
        await stopped(first)
        await first.stop()
        const second = await mailer({ worker: { build: "build-2" } }).start()
        clock.pass(86_400_000)
        assert.equal((await second.claims.resume({ sweep: "build-2" })).length, 0)
        assert.equal((await second.claims.resume({ parkedBefore: "build-2" })).length, 0)
        await sleep(1000)
        assert.equal(asked.length, 4)
        assert.equal(await press(second), "started")
        await isDone()
        assert.equal(asked.length, 5)
    })

    void it("a press in a process that dies after its commit starts the job as soon as a worker is there", async () => {
        answers = [() => Promise.reject(refused())]
        const first = await mailer().start()
        await first.write("mail", PAYLOAD, KEY)
        await stopped(first)
        await first.stop()
        const page = await app().start("client")
        assert.equal(await press(page), "started")
        await page.stop()
        assert.deepEqual([await openRows(store), asked.length], [1, 1])
        await mailer().start()
        await isDone()
        assert.equal(asked.length, 2)
    })

    void it("the sweep and a press at the same moment start the job once, whoever comes first", async () => {
        const worker = await app({ queues: { only: ["none"] } }).runs(definitionOf("orders"), () => Promise.resolve()).start()
        const sweep = (tx: EntityManager): Promise<unknown[]> => tx.query(`select * from ${store.schema}.job_resume(null, 'build-1', true, $1, 3, 300)`, [clock.now()])
        await worker.write("orders", PAYLOAD, { dedupeKey: "orders:1" })
        await park(worker, "orders", 0, "transient")
        clock.pass(301_000)
        const byPress = await begun()
        const id = await idOf("orders")
        assert.equal(await worker.retries.retryById(byPress.manager, id, { by: "anna" }), "started")
        const swept = store.manager.transaction(sweep)
        await waitsForALock()
        await byPress.commitTransaction()
        assert.deepEqual([(await swept).length, (await row("orders"))?.resumes], [0, 1])

        await park(worker, "orders", 1, "transient")
        clock.pass(301_000)
        const bySweep = await begun()
        assert.equal((await sweep(bySweep.manager)).length, 1)
        const pressed = store.manager.transaction((tx) => worker.retries.retryById(tx, id, { by: "anna" }))
        await waitsForALock()
        await bySweep.commitTransaction()
        assert.deepEqual([await pressed, (await row("orders"))?.resumes], ["running", 2])
    })

    void it("however often a person presses, the sweep keeps its three tries and a deploy costs none", async () => {
        const worker = await app({ queues: { only: ["none"] } }).runs(definitionOf("orders"), () => Promise.resolve()).start()
        await worker.write("orders", PAYLOAD, { dedupeKey: "orders:1" })
        const id = await idOf("orders")
        for (let resume = 0; resume < 6; resume += 1) {
            for (let start = 1; start <= 4; start += 1) await worker.claims.fail({ ...writeOf(await claimOf(worker, "orders", resume)), reason: "away" })
            assert.equal(await store.manager.transaction((tx) => worker.retries.retryById(tx, id, { by: "anna" })), "started")
        }
        assert.ok(((await row("orders"))?.token ?? 0) > LET_GO_TOKENS_MAX)
        await worker.claims.letGo(writeOf(await claimOf(worker, "orders", 6)))
        assert.equal((await row("orders"))?.starts, 0, "the start is given back")
        clock.pass(61_000)
        for (let sweep = 0; sweep < RESUME_SWEEP_MAX; sweep += 1) {
            await park(worker, "orders", 6 + sweep, "transient")
            assert.deepEqual(await store.admin(`select given_up from ${store.schema}.jobs where kind = 'orders'`), [{ given_up: false }])
            clock.pass(86_400_000)
            assert.equal((await worker.claims.resume({ sweep: "build-1" })).length, 1, `sweep ${String(sweep + 1)}`)
        }
        await park(worker, "orders", 9, "transient")
        assert.deepEqual(await store.admin(`select given_up from ${store.schema}.jobs where kind = 'orders'`), [{ given_up: true }])
        clock.pass(86_400_000)
        assert.equal((await worker.claims.resume({ sweep: "build-1" })).length, 0, "three times at most")
        assert.equal((await worker.claims.resume({ parkedBefore: "build-2" })).length, 1, "a new build is not bound by it")
    })

    void it("a job without a limit is swept on and on, with a pause that grows to the longest and stays there, and nobody is told of it twice", async () => {
        const worker = app({ queues: { only: ["none"] } })
        await worker.runs(definitionOf("drive"), () => Promise.resolve()).start()
        await worker.write("drive", PAYLOAD, { dedupeKey: "drive:1" })
        const id = await idOf("drive")
        const stop = async (resumeCount: number, failureClass: "transient" | "code", build = "build-1"): Promise<unknown> => {
            const answer = await worker.claims.claim({ kind: "drive", job: "drive", jobKey: id, workspaceId: null, workspaceLimit: null, personOnly: false, sweepPauseMaxSeconds: 1800, correlationId: "proof", payload: PAYLOAD, resumeCount })
            const job = answer.state === "claimed" ? answer.job : assert.fail(answer.state)
            const { alertDue, givenUp, told } = await worker.claims.park({ ...writeOf(job), failureClass, reason: "stopped", build })
            if (alertDue) await worker.claims.alerted(id, resumeCount)
            return { alertDue, givenUp, told }
        }
        const swept = async (): Promise<number> => (await worker.claims.resume({ sweep: "build-1" })).filter(({ kind }) => kind === "drive").length
        const pausesFrom = async (first: number, pauses: readonly number[]): Promise<void> => {
            for (const [index, seconds] of pauses.entries()) {
                if (index > 0) assert.deepEqual(await stop(first + index, "transient"), { alertDue: false, givenUp: false, told: true })
                clock.pass((seconds - 5) * 1000)
                assert.equal(await swept(), 0, `not before ${String(seconds)} seconds`)
                clock.pass(10_000)
                assert.equal(await swept(), 1, `after ${String(seconds)} seconds`)
            }
        }
        assert.deepEqual(await stop(0, "transient"), { alertDue: true, givenUp: false, told: false }, "it is told of once, as a job that is tried again")
        await pausesFrom(0, [300, 600, 1200, 1800, 1800, 1800])
        // far along: neither the number of the pause nor the count of the claims runs over
        await store.admin(`update ${store.schema}.jobs set swept_count = 5000 where kind = 'drive'`)
        await stop(6, "transient")
        await pausesFrom(6, [1800])

        // a press begins anew, with the short pause
        await stop(7, "transient")
        assert.equal(await store.manager.transaction((tx) => worker.retries.retryById(tx, id, { by: "anna" })), "started")
        assert.deepEqual(await stop(8, "transient"), { alertDue: true, givenUp: false, told: false })
        await pausesFrom(8, [300])

        // what does not pass is not swept, and is told of once more; a new build takes it as any other
        assert.deepEqual(await stop(9, "code"), { alertDue: true, givenUp: true, told: true })
        clock.pass(86_400_000)
        assert.equal(await swept(), 0)
        assert.equal((await worker.claims.resume({ parkedBefore: "build-2" })).filter(({ kind }) => kind === "drive").length, 1)
        assert.deepEqual(await stop(10, "transient", "build-2"), { alertDue: true, givenUp: false, told: false })
    })

    void it("the limit is the declaration's: a worker that runs a job without one says so at the claim", async () => {
        const worker = app()
        await worker.runs(definitionOf("drive", { resume: { sweep: "unlimited", longestPauseMinutes: 30 } }), () => Promise.reject(Object.assign(new Error("away"), PASSING))).start()
        await worker.write("drive", PAYLOAD, { dedupeKey: "drive:1" })
        await stopped(worker, "drive")
        assert.deepEqual(worker.parked.map(({ triedAgain, waitsFor }) => ({ triedAgain, waitsFor })), [{ triedAgain: true, waitsFor: undefined }])
        assert.deepEqual(await store.admin(`select sweep_pause_max from ${store.schema}.jobs where kind = 'drive'`), [{ sweep_pause_max: 1800 }])
    })

    void it("a job nobody wrote is unknown, and of two presses that write it one hears that it did", async () => {
        const worker = await mailer().start()
        const send = async (tx: EntityManager): Promise<string> => {
            const answer = await worker.retries.retry(tx, MAIL, PAYLOAD, { by: "anna" })
            if (answer !== "unknown-job") return answer
            return (await worker.outbox.write(tx, "mail", PAYLOAD, { ...KEY, correlationId: "proof" })) ? "written" : "running"
        }
        const first = await begun()
        assert.equal(await send(first.manager), "written")
        const waiting = store.manager.transaction(send)
        await waitsForALock()
        await first.commitTransaction()
        assert.equal(await waiting, "running")
        await isDone()
        assert.equal(asked.length, 1)
        assert.equal(await store.manager.transaction((tx) => worker.retries.retryById(tx, randomUUID(), { by: "anna" })), "unknown-job")
    })

    void it("a tick, which has no row in the outbox, is started by its id", async () => {
        let broken = true
        const worker = await app({ queues: { schedulers: [{ queue: "nightly", id: "nightly", everyMs: 3_600_000 }] } }).runs(definitionOf("nightly"), () => (broken ? Promise.reject(new Error("a defect")) : Promise.resolve())).start()
        await until("it is stopped", async () => (await row("nightly"))?.status === "failed_awaiting_fix" && worker.parked.length === 1)
        broken = false
        const answersOf = (): Promise<JobRetryAnswer> => store.manager.transaction((tx) => worker.retries.retryById(tx, worker.parked[0]?.jobId ?? "", { by: "anna" }))
        assert.deepEqual((await Promise.all([answersOf(), answersOf()])).sort(), ["running", "started"])
        await until("it is done", async () => (await row("nightly"))?.status === "done")
        assert.equal(await answersOf(), "done")
    })

    void it("a job a restore closed is started again, also one no worker had claimed", async () => {
        const worker = await app({ queues: { only: ["none"] } }).runs(MAIL, () => Promise.resolve()).start()
        await worker.write("mail", PAYLOAD, KEY)
        for (const resumes of [1, 2]) {
            await store.admin(`update ${store.schema}.queue set sent_at = now(), ended_at = now()`)
            assert.equal(await press(worker), "started")
            const job = await claimOf(worker, "mail", resumes)
            assert.equal(job.attempt, 1)
            clock.pass(61_000)
        }
    })
})
