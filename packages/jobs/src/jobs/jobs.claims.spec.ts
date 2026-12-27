import assert from "node:assert/strict"
import { test } from "node:test"
import type { EntityManager } from "typeorm"
import { liveOf, RecordingFrames } from "../../test/live-doubles.ts"
import { claimedJob, claimRow, JOB_ID } from "../../test/jobs-doubles.ts"
import { RecordingDatabase, RecordingHost } from "../../test/queue-doubles.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import { JobClaimService, LET_GO_TOKENS_MAX, RESUME_PAUSE_SECONDS, RESUME_SWEEP_MAX } from "./jobs.claims.ts"
import type { ClaimParams } from "./jobs.contracts.ts"
import { JOBS_LOG_EVENTS } from "./jobs.log-events.ts"

const WRITE = { jobId: JOB_ID, expectedFencingToken: 3 }
const PARAMS: ClaimParams = { kind: "mail", job: "mail", jobKey: "key", workspaceId: "w-1", workspaceLimit: 4, personOnly: false, correlationId: "req-1", payload: { n: 1 } }

const refusedWith = (code: string) => (cause: unknown): boolean => cause instanceof JobsError && cause.code === code

const world = (answers: Readonly<Record<string, () => unknown[]>> = {}) => {
    const host = new RecordingHost()
    const database = new RecordingDatabase(answers)
    return { host, database, claims: new JobClaimService({ manager: database.manager, schema: "app_jobs" }, host, { id: "worker-1", leaseMs: 60_000 }) }
}

test("a job that found no place is put back under its token, and says since when", async () => {
    const since = new Date("2025-12-31T23:00:00.000Z")
    const { claims, database, host } = world({ job_put_back: () => [{ since }] })
    const nextTryAt = new Date(host.at.getTime() + 5000)
    assert.equal(await claims.putBack({ ...WRITE, reason: "full", nextTryAt }), since)
    assert.deepEqual(database.argsOf("job_put_back"), [[JOB_ID, 3, "full", host.at, nextTryAt]])
    await assert.rejects(world().claims.putBack({ ...WRITE, reason: "full", nextTryAt }), refusedWith(JOBS_ERROR_CODES.FencedOut))
})

test("a claim names the worker, the lease and the limit of the workspace, and answers the job with its token as a number", async () => {
    const { claims, database, host } = world({ job_take: () => [claimRow()] })
    assert.deepEqual(await claims.claim(PARAMS), { state: "claimed", job: claimedJob() })
    assert.deepEqual(database.argsOf("job_take"), [["mail", "mail", "key", "worker-1", new Date(host.at.getTime() + 60_000), '{"n":1}', host.at, "w-1", 4, "req-1", false, null, null, null, null]])
    await claims.claim({ ...PARAMS, topic: { principalId: "anna", root: "order-1" } })
    assert.deepEqual(database.argsOf("job_take")[1]?.slice(-4), ["anna", "order-1", null, null])
})

test("what a claim, an end, a failure, a park and a resume changed is handed on; a claim that got nothing hands on nothing", async () => {
    const live = liveOf()
    const answers = { job_complete: () => [{ live }], job_fail: () => [{ live }], job_park: () => [{ live, alert_due: false, given_up: false, told: false }], job_resume: () => [{ live }] }
    const database = new RecordingDatabase({ ...answers, job_take: () => [{ ...claimRow(), live }] })
    const frames = new RecordingFrames()
    const claims = new JobClaimService({ manager: database.manager, schema: "app_jobs" }, new RecordingHost(), { id: "w", leaseMs: 1000 }, frames)
    const write = { jobId: "1", expectedFencingToken: 1 }
    await claims.claim(PARAMS)
    await claims.complete(write)
    await claims.fail({ ...write, reason: "away" })
    await claims.park({ ...write, failureClass: "code", reason: "broken", build: "b1" })
    await claims.resume({ jobId: "1" })
    assert.deepEqual(frames.taken, Array.from({ length: 5 }, () => ({ manager: database.manager, live: [live] })))
    const held = new RecordingFrames()
    const other = new RecordingDatabase({ job_take: () => [{ outcome: "held", lease_expires_at: null, live: null }] })
    await new JobClaimService({ manager: other.manager, schema: "app_jobs" }, new RecordingHost(), { id: "w", leaseMs: 1000 }, held).claim(PARAMS)
    assert.deepEqual(held.taken, [])
})

test("a job that cannot be claimed is over, or waits a time that fits the reason", async () => {
    const waitFor = async (row: object): Promise<readonly [string, number]> => {
        const { claims } = world({ job_take: () => [row] })
        const answer = await claims.claim(PARAMS)
        assert.ok(answer.state === "waits")
        return [answer.deferral.reason, answer.deferral.afterMs]
    }
    assert.deepEqual(await world({ job_take: () => [{ outcome: "done" }] }).claims.claim(PARAMS), { state: "over" })
    assert.deepEqual(await world().claims.claim(PARAMS), { state: "over" })
    const [slot, slotMs] = await waitFor({ outcome: "busy" })
    assert.equal(slot, "slot")
    assert.ok(slotMs >= 2000 && slotMs < 5000)
    assert.deepEqual(await waitFor({ outcome: "inert" }), ["inert", 60_000])
    const at = new RecordingHost().at.getTime()
    assert.deepEqual(await waitFor({ outcome: "held", lease_expires_at: new Date(at + 10_000) }), ["held", 11_000])
    assert.deepEqual(await waitFor({ outcome: "held", lease_expires_at: new Date(at - 10_000) }), ["held", 1000])
    assert.deepEqual(await waitFor({ outcome: "held", lease_expires_at: new Date(at + 600_000) }), ["held", 30_000])
    assert.deepEqual(await waitFor({ outcome: "held", lease_expires_at: null }), ["held", 1000])
})

test("a parked job nobody was told of is answered with why it was set aside", async () => {
    const { claims } = world({ job_take: () => [claimRow({ outcome: "unalerted", failure_class: "config", error: "no key", parked_build: "b1", given_up: true, told: true })] })
    assert.deepEqual(await claims.claim(PARAMS), { state: "unalerted", job: claimedJob(), park: { failureClass: "config", reason: "no key", build: "b1" }, standing: { givenUp: true, told: true } })
})

test("every write names the token, and is refused when the token is no longer the job's", async () => {
    const answers = { job_advance: () => [{}], job_complete: () => [{}], job_fail: () => [{}], job_park: () => [{ alert_due: true, given_up: true, told: false }], job_heartbeat: () => [{}], job_long_alert_due: () => [{}] }
    const { claims, database, host } = world(answers)
    await claims.advance({ ...WRITE, step: "paid" })
    await claims.complete(WRITE)
    await claims.fail({ ...WRITE, reason: "late" })
    await claims.fail({ ...WRITE, reason: "late", nextTryAt: host.at })
    assert.deepEqual(await claims.park({ ...WRITE, failureClass: "code", reason: "broken", build: "b1" }), { alertDue: true, givenUp: true, told: false })
    assert.equal(await claims.heartbeat(WRITE), true)
    await claims.alerted(JOB_ID, 2)
    assert.equal(await claims.longAlertDue(WRITE), true)
    await claims.longAlerted(JOB_ID)
    await claims.letGo(WRITE)
    assert.deepEqual(database.calls, [
        { name: "job_advance", args: [JOB_ID, 3, "paid", host.at] },
        { name: "job_complete", args: [JOB_ID, 3, host.at] },
        { name: "job_fail", args: [JOB_ID, 3, "late", host.at, null] },
        { name: "job_fail", args: [JOB_ID, 3, "late", host.at, host.at] },
        { name: "job_park", args: [JOB_ID, 3, "code", "broken", "b1", host.at, RESUME_SWEEP_MAX] },
        { name: "job_heartbeat", args: [JOB_ID, 3, new Date(host.at.getTime() + 60_000)] },
        { name: "job_alerted", args: [JOB_ID, 2, host.at] },
        { name: "job_long_alert_due", args: [JOB_ID, 3] },
        { name: "job_long_alerted", args: [JOB_ID, host.at] },
        { name: "job_let_go", args: [JOB_ID, 3, host.at, LET_GO_TOKENS_MAX] },
    ])
    const lost = world().claims
    assert.equal(await lost.longAlertDue(WRITE), false)
    await assert.rejects(lost.advance({ ...WRITE, step: "paid" }), refusedWith(JOBS_ERROR_CODES.FencedOut))
    await assert.rejects(lost.complete(WRITE), refusedWith(JOBS_ERROR_CODES.FencedOut))
    assert.equal(await lost.heartbeat(WRITE), false)
})

test("work under the fence shares its transaction, and does not start when the token is lost", async () => {
    const { claims, database } = world({ job_fence: () => [{}], job_complete: () => [{}] })
    assert.equal(await claims.withFence(WRITE, () => Promise.resolve("written")), "written")
    assert.equal(await claims.finish(WRITE, () => Promise.resolve("ended")), "ended")
    assert.deepEqual(database.calls.map(({ name }) => name), ["job_fence", "job_fence", "job_complete"])
    assert.deepEqual(database.transactions, ["committed", "committed"])
    const lost = world()
    let worked = false
    await assert.rejects(lost.claims.withFence(WRITE, () => Promise.resolve(void (worked = true))), refusedWith(JOBS_ERROR_CODES.FencedOut))
    assert.equal(worked, false)
    assert.deepEqual(lost.database.transactions, ["rolled back"])
})

test("inside a scope a write finds the token by itself; outside one it is refused, or runs in a plain transaction", async () => {
    const { claims, database } = world({ job_fence: () => [{}], job_complete: () => [{}] })
    await claims.fencedScope(WRITE, async () => {
        assert.equal(await claims.fenced(() => Promise.resolve(1)), 1)
        assert.equal(await claims.fencedOr(database.manager, () => Promise.resolve(2)), 2)
        assert.equal(await claims.finishScoped(() => Promise.resolve(3)), 3)
    })
    assert.deepEqual(database.argsOf("job_fence"), [[JOB_ID, 3], [JOB_ID, 3], [JOB_ID, 3]])
    await assert.rejects(claims.fenced(() => Promise.resolve(1)), refusedWith(JOBS_ERROR_CODES.ScopeMissing))
    await assert.rejects(claims.finishScoped(() => Promise.resolve(1)), refusedWith(JOBS_ERROR_CODES.ScopeMissing))
    assert.equal(await claims.fencedOr(database.manager, () => Promise.resolve(4)), 4)
    assert.equal(database.argsOf("job_fence").length, 3)
})

test("a resume says who asks: a person by the id, a new build by its name, the sweep with both its bound and its build", async () => {
    const resumed = { id: JOB_ID, kind: "mail", job: "mail", workspace_id: null, job_key: "key", payload: {}, correlation_id: "req-1", resume_count: 2, by_relay: false }
    const { claims, database, host } = world({ job_resume: () => [resumed] })
    const [job] = await claims.resume({ jobId: JOB_ID })
    assert.equal(job?.deliveryId, "key.r2")
    assert.equal(job.byRelay, false)
    await claims.resume({ parkedBefore: "b2" })
    await claims.resume({ sweep: "b2" })
    const bounds = [host.at, RESUME_SWEEP_MAX, RESUME_PAUSE_SECONDS]
    assert.deepEqual(database.argsOf("job_resume"), [[JOB_ID, null, false, ...bounds], [null, "b2", false, ...bounds], [null, "b2", true, ...bounds]])
})

test("the parked jobs are listed with their reason", async () => {
    const [parkedAt, parkedSince] = [new Date("2026-01-01T00:00:00.000Z"), new Date("2025-12-31T00:00:00.000Z")]
    const { claims } = world({ job_awaiting_fix: () => [{ id: JOB_ID, kind: "mail", job: "mail", workspace_id: null, failure_class: "code", error: "broken", parked_at: parkedAt, parked_since: parkedSince, parked_build: "b1", resume_count: 1 }] })
    const [parked] = await claims.awaitingFix()
    assert.deepEqual([parked?.jobId, parked?.failureClass, parked?.reason, parked?.parkedAt, parked?.parkedSince, parked?.parkedBuild, parked?.resumeCount], [JOB_ID, "code", "broken", parkedAt, parkedSince, "b1", 1])
})

test("the key of a run changes with every claim, the key of an act never; a part with a separator is refused", () => {
    const { claims } = world()
    assert.equal(claims.runKey(claimedJob(), "pay"), `${JOB_ID}:pay:3`)
    assert.equal(claims.effectKey(claimedJob(), "pay"), `${JOB_ID}:pay`)
    assert.equal(claims.effectKey(claimedJob({ fencingToken: 9 }), "pay", "1"), `${JOB_ID}:pay:1`)
    assert.throws(() => claims.runKey(claimedJob(), "a:b"), refusedWith(JOBS_ERROR_CODES.RunKeyInvalid))
    assert.throws(() => claims.effectKey(claimedJob(), "pay", "1:2"), refusedWith(JOBS_ERROR_CODES.RunKeyInvalid))
})

test("a delivery whose row the database does not have is over, and an error in the log", async () => {
    const { claims, host } = world({ job_take: () => [{ outcome: "unknown" }] })
    assert.deepEqual(await claims.claim(PARAMS), { state: "over" })
    assert.deepEqual(host.lines.map(({ level, event }) => [level, event]), [["error", JOBS_LOG_EVENTS.DeliveryUnknown]])
})

test("a guarded write inside the fenced transaction of its job is part of it; that of another job is not", async () => {
    const tx = new RecordingDatabase({ job_fence: () => [{}], job_advance: () => [{}], job_complete: () => [{}] })
    const outside = new RecordingDatabase({ job_advance: () => [{}] })
    const manager = Object.assign(Object.create(null) as object, { query: outside.manager.query.bind(outside.manager), transaction: tx.manager.transaction.bind(tx.manager) })
    const claims = new JobClaimService({ manager: manager as unknown as EntityManager, schema: "app_jobs" }, new RecordingHost(), { id: "w", leaseMs: 1000 })
    await claims.withFence(WRITE, async () => {
        await claims.advance({ ...WRITE, step: "two" })
        await claims.advance({ ...WRITE, jobId: "other", step: "two" })
        await claims.complete(WRITE)
    })
    await claims.advance({ ...WRITE, step: "three" })
    assert.deepEqual(tx.calls.map(({ name }) => name), ["job_fence", "job_advance", "job_complete"])
    assert.equal(outside.calls.length, 2)
})
