import assert from "node:assert/strict"
import { test } from "node:test"
import { claimedJob, JOB_ID } from "../../proof/jobs-doubles.ts"
import { RecordingDatabase, RecordingHost } from "../../proof/queue-doubles.ts"
import { QueueOutboxWriter } from "../queue/queue.outbox.ts"
import type { QueueSchedulerDefinition } from "../queue/index.ts"
import type { FencedProcessor } from "./fenced.processor.ts"
import { JobClaimService } from "./jobs.claims.ts"
import { JOBS_LOG_EVENTS } from "./jobs.log-events.ts"
import { ParkedJobResumeRequestsService, ParkedJobResumerService, ParkedJobsSweepProcessor } from "./jobs.resume.ts"

const resumedRow = (byRelay: boolean, id = JOB_ID): object => ({ id, kind: "mail", job: "mail", workspace_id: null, job_key: id, payload: {}, correlation_id: "req-1", resume_count: 1, by_relay: byRelay })

const world = (rows: object[] = [], broken = false, unalerted: object[] = []) => {
    const host = new RecordingHost()
    const database = new RecordingDatabase({ job_resume: () => rows, job_unalerted_ticks: () => unalerted })
    const store = { manager: database.manager, schema: "app_jobs" }
    const redelivered: string[] = []
    const redelivery = { redeliver: ({ deliveryId }: { readonly deliveryId: string }): Promise<void> => (broken ? Promise.reject(new Error("no broker")) : Promise.resolve(void redelivered.push(deliveryId))) }
    const resumer = new ParkedJobResumerService("b2", new JobClaimService(store, host, { id: "w", leaseMs: 1000 }), redelivery, host)
    const filters = (): unknown[] => database.argsOf("job_resume").map(([jobId, build, sweep]) => [jobId, build, sweep])
    return { host, database, store, redelivered, resumer, filters }
}

test("a start hands back what another build set aside; the relay takes it, and only a tick goes to the broker from here", async () => {
    const { host, redelivered, resumer, filters } = world([resumedRow(true), resumedRow(false, "tick")])
    await resumer.onApplicationBootstrap()
    assert.deepEqual(filters(), [[null, "b2", false]])
    assert.deepEqual(redelivered, ["tick.r1"])
    assert.deepEqual(host.lines, [{ level: "info", event: JOBS_LOG_EVENTS.Resumed, fields: { count: 2 } }])
})

test("nothing to hand back says nothing", async () => {
    const { host, resumer } = world()
    assert.equal(await resumer.sweep(), 0)
    assert.deepEqual(host.lines, [])
})

test("a tick the broker does not take stays for the next resume, and is an error only for the person who named it", async () => {
    const { host, resumer } = world([resumedRow(false)], true)
    assert.equal(await resumer.sweep(), 1)
    assert.equal(host.lines[0]?.event, JOBS_LOG_EVENTS.ResumeFailed)
    await assert.rejects(resumer.resume({ jobId: JOB_ID }), /no broker/u)
})

test("the sweep registers itself with its own schedule, and hands back the one job its payload names", async () => {
    const { resumer, filters } = world()
    const processors: FencedProcessor[] = []
    const schedules: QueueSchedulerDefinition[] = []
    const sweep = new ParkedJobsSweepProcessor(resumer, { add: (processor) => { processors.push(processor) }, handles: () => false }, { addScheduler: (schedule) => { schedules.push(schedule) } })
    sweep.onModuleInit()
    assert.deepEqual(processors, [sweep])
    assert.deepEqual(schedules, [{ queue: "platform.jobs.sweep", job: "parked-jobs-sweep", id: "parked-jobs:sweep", everyMs: 900_000 }])
    assert.equal(sweep.definition.guard(null), false)
    assert.equal(sweep.definition.onceKey({}), "resume:all")
    await sweep.process(claimedJob({ payload: { tickId: "t" } }))
    await sweep.process(claimedJob({ payload: { jobId: "" } }))
    await sweep.process(claimedJob({ payload: { jobId: JOB_ID } }))
    assert.deepEqual(filters(), [[null, "b2", true], [null, "b2", true], [JOB_ID, null, false]])
})

test("a request is one row in the outbox, for one job or for a sweep", async () => {
    const { host, database, store } = world()
    const requests = new ParkedJobResumeRequestsService(store, new QueueOutboxWriter({ schema: "app_jobs" }, host))
    await requests.request(JOB_ID)
    await requests.request()
    await requests.request("")
    const written = database.argsOf("queue_write")
    assert.deepEqual(written.map(([queue, job]) => [queue, job]), Array.from({ length: 3 }, () => ["platform.jobs.sweep", "parked-jobs-sweep"]))
    assert.deepEqual(written.map((args) => args[2]), [JSON.stringify({ jobId: JOB_ID }), "{}", "{}"])
    assert.deepEqual(database.transactions, ["committed", "committed", "committed"])
})

test("a sweep gives the broker each parked tick again whose alert was never raised, under an id it has not seen", async () => {
    const { database, redelivered, resumer, host } = world([], false, [{ ...resumedRow(false, "tick"), resume_count: 0 }, resumedRow(false, "other")])
    assert.equal(await resumer.sweep(), 0)
    assert.deepEqual(redelivered, ["tick.r0", "other.r1"])
    assert.deepEqual(database.calls.map(({ name }) => name), ["job_unalerted_ticks", "job_resume"])
    assert.deepEqual(host.lines, [])
})
