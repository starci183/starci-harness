import assert from "node:assert/strict"
import { test } from "node:test"
import { definitionOf } from "../../test/jobs-declarations.ts"
import { claimRow, JOB_ID, SpecProcessor } from "../../test/jobs-doubles.ts"
import { RecordingDatabase, RecordingHost } from "../../test/queue-doubles.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import type { JobRun, JobsHost, JobsMetrics, JobStart, LongRunningJobs } from "../host.ts"
import type { QueueDelivery, QueueHandler } from "../queue/index.ts"
import { beginAct, tokenFor } from "./claim.scope.ts"
import { JobClaimService } from "./jobs.claims.ts"
import type { FlowAlert, ParkedFlowAlert } from "./jobs.contracts.ts"
import { JOBS_LOG_EVENTS } from "./jobs.log-events.ts"
import { JobNotNow } from "./not-now.ts"
import { JobRunnerService } from "./jobs.runner.ts"
import type { JobRunnerOptions } from "./jobs.runner.ts"

const DELIVERY: QueueDelivery = { id: `${JOB_ID}.r1`, queue: "mail", job: "mail", workspaceId: "w-1", correlationId: "req-1", payload: { n: 1 }, dueAt: null }
const PASSING = Object.assign(new Error("the provider is away"), { code: "ECONNRESET" })
const SINCE = new Date("2025-12-31T23:00:00.000Z")
const full = (): Promise<never> => Promise.reject(new JobNotNow({ afterMs: 5000, reason: "full" }))
const parkedOf = (alerts: readonly FlowAlert[]): readonly ParkedFlowAlert[] => alerts.filter((alert) => alert.kind !== "flow-long")
const isFencedOut = (cause: unknown): boolean => cause instanceof JobsError && cause.code === JOBS_ERROR_CODES.FencedOut
const settle = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve) })

const world = (answers: Readonly<Record<string, () => unknown[]>> = {}, options: Partial<JobRunnerOptions> = {}) => {
    const host = new RecordingHost()
    const picked: (readonly [string, number])[] = []
    const measured = { logger: host.logger, clock: host.clock, timer: host.timer, correlation: host.correlation, metrics: { backlog: host.metrics.backlog, pickedUp: (queue: string, seconds: number): void => { picked.push([queue, seconds]) } } }
    const database = new RecordingDatabase({ job_take: () => [claimRow()], job_complete: () => [{}], job_fail: () => [{}], job_put_back: () => [{ since: SINCE }], job_park: () => [{ alert_due: true, given_up: true, told: false }], job_long_alert_due: () => [{}], job_heartbeat: () => [{}], ...answers })
    const claims = new JobClaimService({ manager: database.manager, schema: "app_jobs" }, measured, { id: "worker-1", leaseMs: 60_000 })
    const alerts: FlowAlert[] = []
    const ears = { deaf: false }
    const handlers: QueueHandler[] = []
    const queues = { add: (handler: QueueHandler): void => { handlers.push(handler) }, addScheduler: (): void => undefined, worked: () => handlers.map(({ queue }) => queue) }
    const raise = (alert: FlowAlert): Promise<void> => {
        if (ears.deaf) return Promise.reject(new Error("nobody answers"))
        alerts.push(alert)
        return Promise.resolve()
    }
    const runner = new JobRunnerService({ worker: { leaseMs: 60_000, build: "b1" }, ...options }, claims, queues, { raise }, measured)
    const calls = (): string[] => database.calls.map(({ name }) => name)
    const events = (): string[] => host.lines.map(({ event }) => event)
    return { host, database, alerts, ears, handlers, runner, picked, calls, events }
}

test("a job is claimed by the key of its row, run, and ended; its heartbeat stops with it", async () => {
    const { host, database, handlers, runner, calls } = world()
    const seen: number[] = []
    runner.add(new SpecProcessor((job) => { seen.push(job.attempt); return Promise.resolve() }))
    assert.equal(await handlers[0]?.handle(DELIVERY), undefined)
    assert.deepEqual(seen, [1])
    assert.equal(database.argsOf("job_take")[0]?.[2], JOB_ID, "the suffix of the resume is no part of the key")
    assert.deepEqual(calls(), ["job_take", "job_complete"])
    assert.deepEqual(host.waits.map(({ delayMs, cancelled }) => [delayMs, cancelled]), [[20_000, true]])
})

test("two processors for one job are refused; another job of the queue is not", () => {
    const { runner } = world()
    runner.add(new SpecProcessor())
    runner.add(new SpecProcessor(undefined, definitionOf("mail", { name: "digest" })))
    assert.equal(runner.handles("mail", "digest"), true)
    assert.equal(runner.handles("mail", "other"), false)
    assert.throws(() => { runner.add(new SpecProcessor()) }, (cause: unknown) => cause instanceof JobsError && cause.code === JOBS_ERROR_CODES.ProcessorDuplicate)
})

test("the limit of a workspace is the default, that of the app or that of the queue, and none for a job without a workspace", async () => {
    const limitOf = async (workspaceConcurrency?: JobRunnerOptions["workspaceConcurrency"], workspaceId: string | null = "w-1"): Promise<unknown> => {
        const { database, runner } = world({}, workspaceConcurrency === undefined ? {} : { workspaceConcurrency })
        runner.add(new SpecProcessor())
        await runner.run({ ...DELIVERY, workspaceId })
        return database.argsOf("job_take")[0]?.[8]
    }
    assert.equal(await limitOf(), 4)
    assert.equal(await limitOf({ default: 2 }), 2)
    assert.equal(await limitOf({ default: 2, byQueue: { mail: 1 } }), 1)
    assert.equal(await limitOf({ default: 2 }, null), null)
})

test("a job that is over ends its delivery, one that waits comes back; neither runs", async () => {
    for (const [row, reason] of [[{ outcome: "done" }, undefined], [{ outcome: "inert" }, "inert"]] as const) {
        const { runner, calls } = world({ job_take: () => [row] })
        runner.add(new SpecProcessor(() => Promise.reject(new Error("it ran"))))
        assert.equal((await runner.run(DELIVERY))?.reason, reason)
        assert.deepEqual(calls(), ["job_take"])
    }
})

test("a claim the database did not answer is logged, and the delivery comes back", async () => {
    const { runner, events } = world({ job_take: () => { throw new Error("away") } })
    runner.add(new SpecProcessor())
    const answer = await runner.run(DELIVERY)
    assert.equal(answer?.reason, "unrecorded")
    assert.ok(answer.afterMs >= 5000 && answer.afterMs < 15_000)
    assert.deepEqual(events(), [JOBS_LOG_EVENTS.DeliveryWaits])
})

test("a failure that passes waits as the ladder says, also when it could not be written down", async () => {
    const { database, runner, alerts, host } = world({ job_take: () => [claimRow({ starts: 2 })] })
    runner.add(new SpecProcessor(() => Promise.reject(PASSING)))
    assert.deepEqual(await runner.run(DELIVERY), { afterMs: 10_000, reason: "ladder" })
    assert.deepEqual(database.argsOf("job_fail")[0]?.slice(2), ["Error: the provider is away", host.at, new Date(host.at.getTime() + 10_000)])
    assert.equal(alerts.length, 0)
    const silent = world({ job_fail: () => { throw new Error("away") } })
    silent.runner.add(new SpecProcessor(() => Promise.reject(PASSING)))
    assert.deepEqual(await silent.runner.run(DELIVERY), { afterMs: 5000, reason: "ladder" })
    assert.deepEqual(silent.events(), [JOBS_LOG_EVENTS.DeliveryFailed, JOBS_LOG_EVENTS.FailureNotRecorded])
})

test("a job that finds no place is put back, also on its last start and in a process that stops, and nobody is told", async () => {
    const { runner, host, database, calls, alerts } = world({ job_take: () => [claimRow({ starts: 4 })] })
    runner.add(new SpecProcessor(full))
    runner.onModuleDestroy()
    assert.deepEqual(await runner.run(DELIVERY), { afterMs: 5000, reason: "not-now" })
    assert.deepEqual(database.argsOf("job_put_back"), [[JOB_ID, 3, "full", host.at, new Date(host.at.getTime() + 5000)]])
    assert.deepEqual([calls(), alerts], [["job_take", "job_put_back"], []])
    assert.deepEqual(host.lines, [{ level: "info", event: JOBS_LOG_EVENTS.PutBack, fields: { jobId: JOB_ID, queue: "mail", job: "mail", reason: "full", afterMs: 5000, since: SINCE } }])
})

test("one that asks to wait after it had begun an act has failed, and says which act", async () => {
    const { runner, database, calls } = world()
    runner.add(new SpecProcessor(() => { beginAct(`${JOB_ID}:send`); return full() }))
    assert.deepEqual(await runner.run(DELIVERY), { afterMs: 5000, reason: "ladder" })
    assert.deepEqual(calls(), ["job_take", "job_fail"])
    assert.equal(database.argsOf("job_fail")[0]?.[2], `JOBS_NOT_NOW_REFUSED: the work asked to wait (full) after this start had begun the outside act ${JOB_ID}:send, so the start counts`)
})

test("a put-back that lost its claim, or could not be written, leaves the start counted and comes back", async () => {
    const answered = async (put: () => unknown[]): Promise<unknown> => {
        const { runner, calls } = world({ job_put_back: put })
        runner.add(new SpecProcessor(full))
        return [(await runner.run(DELIVERY))?.reason, calls()]
    }
    assert.deepEqual(await answered(() => []), ["held", ["job_take", "job_put_back"]])
    assert.deepEqual(await answered(() => { throw new Error("away") }), ["unrecorded", ["job_take", "job_put_back"]])
})

test("a defect, the last start, a job whose every worker died, a refused payload and a job nobody runs are set aside, each with one alert", async () => {
    const defect = (): Promise<void> => Promise.reject(new Error("a defect"))
    const cases = [
        { starts: 1, work: defect, expected: ["code", "Error: a defect"] },
        { starts: 4, work: (): Promise<void> => Promise.reject(PASSING), expected: ["transient", "Error: the provider is away"] },
        { starts: 5, work: defect, expected: ["code", "every start ended with its worker, before the job could settle"] },
    ]
    for (const { starts, work, expected } of cases) {
        const { runner, alerts, database, host } = world({ job_take: () => [claimRow({ starts })] })
        runner.add(new SpecProcessor(work))
        assert.equal(await runner.run(DELIVERY), undefined)
        assert.deepEqual(parkedOf(alerts).map(({ failureClass, reason }) => [failureClass, reason]), [expected])
        assert.deepEqual(database.argsOf("job_alerted"), [[JOB_ID, 0, host.at]])
    }
    const refusing = world()
    refusing.runner.add(new SpecProcessor(undefined, definitionOf("mail", { guard: (payload): payload is object => payload === null })))
    assert.equal(await refusing.runner.run(DELIVERY), undefined)
    assert.deepEqual(parkedOf(refusing.alerts).map(({ failureClass }) => failureClass), ["input"])
    assert.equal(refusing.database.argsOf("job_take")[0]?.[8], null, "it takes no place of its workspace")
    const unknown = world()
    assert.equal(await unknown.runner.run(DELIVERY), undefined)
    assert.deepEqual(parkedOf(unknown.alerts).map(({ failureClass, reason }) => [failureClass, reason]), [["config", "no processor runs mail of mail"]])
})

test("an alert is written as raised only after it was: until then the delivery comes back, and finds the parked job", async () => {
    const { runner, alerts, ears, database, events } = world()
    runner.add(new SpecProcessor(() => Promise.reject(new Error("a defect"))))
    ears.deaf = true
    const answer = await runner.run(DELIVERY)
    assert.equal(answer?.reason, "alert")
    assert.ok(answer.afterMs >= 30_000 && answer.afterMs < 60_000)
    assert.equal(database.argsOf("job_alerted").length, 0)
    assert.deepEqual(events(), [JOBS_LOG_EVENTS.Parked, JOBS_LOG_EVENTS.AlertFailed])

    const again = world({ job_take: () => [claimRow({ outcome: "unalerted", failure_class: "code", error: "a defect", parked_build: "b0", resume_count: 2 })] })
    again.runner.add(new SpecProcessor(() => Promise.reject(new Error("it ran"))))
    assert.equal(await again.runner.run(DELIVERY), undefined)
    assert.deepEqual(parkedOf(again.alerts).map(({ reason, build, resumeCount }) => [reason, build, resumeCount]), [["a defect", "b0", 2]])
    assert.deepEqual(again.calls(), ["job_take", "job_alerted"])
    assert.equal(alerts.length, 0)
})

test("a park that raised its alert before raises none; one that could not be written, or lost its claim, comes back", async () => {
    const parkedWith = async (park: () => unknown[]): Promise<readonly [string | undefined, number]> => {
        const { runner, alerts } = world({ job_park: park })
        runner.add(new SpecProcessor(() => Promise.reject(new Error("a defect"))))
        return [(await runner.run(DELIVERY))?.reason, alerts.length]
    }
    assert.deepEqual(await parkedWith(() => [{ alert_due: false, given_up: false, told: true }]), [undefined, 0])
    assert.deepEqual(await parkedWith(() => { throw new Error("away") }), ["unrecorded", 0])
    assert.deepEqual(await parkedWith(() => []), ["held", 0])
})

test("a worker that lost its claim neither fails nor parks the job", async () => {
    const { runner, calls, events } = world({ job_complete: () => [] })
    runner.add(new SpecProcessor())
    assert.deepEqual(await runner.run(DELIVERY), { afterMs: 5000, reason: "held" })
    assert.deepEqual(calls(), ["job_take", "job_complete"])
    assert.deepEqual(events(), [JOBS_LOG_EVENTS.FencedOut])
})

test("the alert says whether the job is tried again by itself, and a second one that it no longer is", async () => {
    const told = async (park: object, claim: Readonly<Record<string, unknown>> = {}): Promise<unknown> => {
        const { runner, alerts } = world({ job_park: () => [park], job_take: () => [claimRow(claim)] })
        runner.add(new SpecProcessor(() => Promise.reject(new Error("a defect"))))
        await runner.run(DELIVERY)
        return alerts.map((alert) => [alert.kind, "triedAgain" in alert && alert.triedAgain, alert.action])
    }
    assert.deepEqual(await told({ alert_due: true, given_up: false, told: false }), [["flow-parked", true, "resume"]])
    assert.deepEqual(await told({ alert_due: true, given_up: true, told: false }), [["flow-parked", false, "resume"]])
    assert.deepEqual(await told({ alert_due: true, given_up: true, told: true }), [["flow-given-up", false, "resume"]])
    assert.deepEqual(await told({}, { outcome: "unalerted", given_up: true, told: true }), [["flow-given-up", false, "resume"]], "a worker died before it told")
})

test("the alert of a job nobody but a person starts again says what it waits for", async () => {
    const lost = new JobsError({ code: JOBS_ERROR_CODES.EffectOutcomeUnknown, params: { key: "k" } })
    const told = async (resume: "sweep" | "person", cause: Error): Promise<unknown> => {
        const { runner, alerts } = world()
        runner.add(new SpecProcessor(() => Promise.reject(cause), definitionOf("mail", { resume })))
        await runner.run(DELIVERY)
        return alerts.map((alert) => "waitsFor" in alert ? alert.waitsFor : "not said")
    }
    assert.deepEqual(await told("sweep", new Error("a defect")), ["not said"])
    assert.deepEqual(await told("person", new Error("a defect")), ["person"])
    assert.deepEqual(await told("person", lost), ["outcome"])
    assert.deepEqual(await told("sweep", lost), ["outcome"])
})

test("a claim says which resume handed the delivery over, and an outdated one is over", async () => {
    const { runner, database, calls } = world({ job_take: () => [{ outcome: "outdated" }] })
    runner.add(new SpecProcessor())
    assert.equal(await runner.run({ ...DELIVERY, id: `${JOB_ID}.r2` }), undefined)
    assert.equal(database.argsOf("job_take")[0]?.at(-2), 2)
    assert.deepEqual(calls(), ["job_take"])
})

test("a claim says the longest pause of a job that is swept without limit", async () => {
    const pauses: unknown[] = []
    for (const resume of [undefined, "sweep", "person", { sweep: "unlimited", longestPauseMinutes: 30 }] as const) {
        const { runner, database } = world()
        runner.add(new SpecProcessor(undefined, definitionOf("mail", { resume })))
        await runner.run(DELIVERY)
        pauses.push(database.argsOf("job_take")[0]?.at(-1))
    }
    assert.deepEqual(pauses, [null, null, null, 1800])
})

test("the work of a processor runs under its claim", async () => {
    const { runner } = world()
    const tokens: (number | null)[] = []
    runner.add(new SpecProcessor(() => { tokens.push(tokenFor(JOB_ID), tokenFor("another")); return Promise.resolve() }))
    await runner.run(DELIVERY)
    assert.deepEqual([...tokens, tokenFor(JOB_ID)], [3, null, null])
})

test("the claim is renewed every third of its time, after a failed renewal too, and no longer once it is lost", async () => {
    const answers = [(): unknown[] => [{}], (): unknown[] => { throw new Error("away") }, (): unknown[] => []]
    const { host, database, runner, events } = world({ job_heartbeat: () => answers.shift()?.() ?? [] })
    let finish = (): void => undefined
    runner.add(new SpecProcessor(() => new Promise((resolve) => { finish = resolve })))
    const running = runner.run(DELIVERY)
    for (let beat = 0; beat < 3; beat += 1) {
        await settle()
        assert.equal(host.waits.length, beat + 1)
        host.waits[beat]?.callback()
    }
    await settle()
    assert.equal(host.waits.length, 3, "a lost claim is not renewed")
    assert.equal(database.argsOf("job_heartbeat").length, 3)
    assert.deepEqual(events(), [JOBS_LOG_EVENTS.HeartbeatFailed])
    finish()
    await running
})

test("only the first start of a job is measured, from the time it was due", async () => {
    const measured = async (row: object, dueAt: number | null): Promise<unknown> => {
        const { runner, picked } = world({ job_take: () => [row] })
        runner.add(new SpecProcessor())
        await runner.run({ ...DELIVERY, dueAt })
        return picked
    }
    const now = new RecordingHost().at.getTime()
    assert.deepEqual(await measured(claimRow({ fencing_token: "1" }), now - 2500), [["mail", 2.5]])
    assert.deepEqual(await measured(claimRow({ fencing_token: "1" }), now + 2500), [["mail", 0]])
    assert.deepEqual(await measured(claimRow({ starts: 1, fencing_token: "2" }), now), [], "a start before it was given back")
    assert.deepEqual(await measured(claimRow({ fencing_token: "1" }), null), [])
})

/** A runner whose app reads what runs very long. */
const measuringLong = (longRunning: (read: () => readonly LongRunningJobs[]) => void) => {
    const host = new RecordingHost()
    const full: JobsHost = { logger: host.logger, clock: host.clock, timer: host.timer, correlation: host.correlation, metrics: { ...host.metrics, longRunning } }
    const database = new RecordingDatabase({ job_take: () => [claimRow()], job_complete: () => [{}], job_heartbeat: () => [{}] })
    const claims = new JobClaimService({ manager: database.manager, schema: "app_jobs" }, full, { id: "worker-1", leaseMs: 60_000 })
    const handlers: QueueHandler[] = []
    const queues = { add: (handler: QueueHandler): void => { handlers.push(handler) }, addScheduler: (): void => undefined, worked: () => handlers.map(({ queue }) => queue) }
    const runner = new JobRunnerService({ worker: { leaseMs: 60_000, build: "b1" } }, claims, queues, { raise: () => Promise.resolve() }, full)
    return { host, handlers, runner }
}

const measuring = (metrics: Partial<JobsMetrics>, answers: Readonly<Record<string, () => unknown[]>> = {}, work: () => Promise<void> = () => Promise.resolve()) => {
    const host = new RecordingHost()
    const runs: JobRun[] = []
    const full: JobsHost = { logger: host.logger, clock: host.clock, timer: host.timer, correlation: host.correlation, metrics: { ...host.metrics, settled: (run) => { runs.push(run) }, ...metrics } }
    const database = new RecordingDatabase({ job_take: () => [claimRow()], job_complete: () => [{}], job_fail: () => [{}], job_put_back: () => [{ since: SINCE }], job_park: () => [{ alert_due: false, given_up: false, told: true }], ...answers })
    const claims = new JobClaimService({ manager: database.manager, schema: "app_jobs" }, full, { id: "worker-1", leaseMs: 60_000 })
    const queues = { add: (): void => undefined, addScheduler: (): void => undefined, worked: () => [] }
    const runner = new JobRunnerService({ worker: { leaseMs: 60_000, build: "b1" } }, claims, queues, { raise: () => Promise.resolve() }, full)
    runner.add(new SpecProcessor(async () => { host.pass(1500); await work() }))
    return { host, runs, run: () => runner.run(DELIVERY) }
}

test("each start that ends is told once: done, tried again, put back, set aside, or lost to another worker", async () => {
    const outcomes = async (answers: Readonly<Record<string, () => unknown[]>>, work: () => Promise<void>): Promise<readonly JobRun[]> => {
        const { run, runs } = measuring({}, answers, work)
        await run()
        return runs
    }
    const start = { queue: "mail", job: "mail", correlationId: "req-1" }
    const broken = new TypeError("no such field")
    assert.deepEqual(await outcomes({}, () => Promise.resolve()), [{ ...start, outcome: "done", seconds: 1.5 }])
    assert.deepEqual(await outcomes({}, () => Promise.reject(PASSING)), [{ ...start, outcome: "retried", seconds: 1.5, failureClass: "transient", cause: PASSING }])
    assert.deepEqual(await outcomes({}, () => Promise.reject(broken)), [{ ...start, outcome: "parked", seconds: 1.5, failureClass: "code", cause: broken }])
    assert.deepEqual(await outcomes({}, full), [{ ...start, outcome: "put-back", seconds: 1.5 }])
    assert.deepEqual(await outcomes({ job_complete: () => [] }, () => Promise.resolve()), [{ ...start, outcome: "lost", seconds: 1.5 }])
})

test("the work runs inside what the app measures with, and a fault of that never reaches the job", async () => {
    const around: JobStart[] = []
    const inside = measuring({ running: (start, work) => { around.push(start); return work() } })
    assert.equal(await inside.run(), undefined)
    assert.deepEqual(around, [{ queue: "mail", job: "mail", correlationId: "req-1" }])
    const broken = measuring({ settled: () => { throw new Error("no registry") } })
    assert.equal(await broken.run(), undefined)
    assert.deepEqual(broken.host.lines.map(({ event }) => event), [JOBS_LOG_EVENTS.MetricsFailed])
    let ran = 0
    const deaf = measuring({ running: () => Promise.reject(new Error("no tracer")) }, {}, () => { ran += 1; return Promise.resolve() })
    assert.equal(await deaf.run(), undefined)
    assert.equal(ran, 1)
    assert.deepEqual(deaf.runs.map(({ outcome }) => outcome), ["done"])
})

test("a measure that breaks after the work was done does not run it again, and one that hides a failure does not make it done", async () => {
    let ran = 0
    const late = measuring({ running: async (_start, work) => { await work(); throw new Error("no collector") } }, {}, () => { ran += 1; return Promise.resolve() })
    assert.equal(await late.run(), undefined)
    assert.equal(ran, 1)
    assert.deepEqual(late.runs.map(({ outcome }) => outcome), ["done"])
    assert.deepEqual(late.host.lines.map(({ event }) => event), [JOBS_LOG_EVENTS.MetricsFailed])
    const hiding = measuring({ running: async <T>(_start: JobStart, work: () => Promise<T>): Promise<T> => work().catch(() => undefined as T) }, {}, () => Promise.reject(new TypeError("no such field")))
    await hiding.run()
    assert.deepEqual(hiding.runs.map(({ outcome }) => outcome), ["parked"])
})

test("a job without a processor waits for a process that has one, and is set aside when none came", async () => {
    const { host, runner, alerts, calls } = world()
    const young = { ...DELIVERY, dueAt: host.at.getTime() }
    assert.deepEqual(await runner.run(young), { afterMs: 15_000, reason: "no-processor" })
    assert.deepEqual(calls(), [])
    host.pass(900_000)
    assert.equal(await runner.run(young), undefined)
    assert.equal(alerts.length, 1)
})

/** A job that never ends, and its renewals. */
const endless = async (answers: Readonly<Record<string, () => unknown[]>> = {}) => {
    const made = world(answers)
    let end = (): void => undefined
    let given: AbortSignal | undefined
    made.runner.add(new SpecProcessor((_job, signal) => new Promise((resolve) => { given = signal; end = resolve })))
    const running = made.runner.run(DELIVERY)
    await settle()
    const beat = async (times: number): Promise<void> => {
        for (let index = 0; index < times; index += 1) {
            made.host.pass(20_000)
            made.host.waits.at(-1)?.callback()
            await settle()
        }
    }
    return { ...made, beat, signal: () => given, stop: async (): Promise<unknown> => { end(); return running } }
}

test("a job that runs on and on is told of after twenty leases, and is a line in the log after as many more", async () => {
    let due = true
    const { host, events, alerts, database, beat, stop } = await endless({ job_long_alert_due: () => (due ? [{}] : []) })
    await beat(59)
    assert.deepEqual(events(), [])
    await beat(1)
    assert.deepEqual(host.lines, [{ level: "error", event: JOBS_LOG_EVENTS.StillRunning, fields: { jobId: JOB_ID, queue: "mail", job: "mail", seconds: 1200 } }])
    assert.deepEqual(alerts, [{ kind: "flow-long", jobId: JOB_ID, flowKind: "mail", job: "mail", workspaceId: "w-1", correlationId: "req-1", payload: { n: 1 }, attempt: 1, resumeCount: 0, build: "b1", seconds: 1200, action: "look" }])
    assert.equal(database.argsOf("job_long_alerted").length, 1)
    due = false
    await beat(60)
    assert.equal(events().length, 2)
    assert.equal(alerts.length, 1)
    assert.equal(await stop(), undefined)
})

test("a process that closed renews the claim of a job no longer, though its work never ended", async () => {
    const { handlers, host, database, beat, signal } = await endless()
    await beat(1)
    assert.equal(signal()?.aborted, false)
    await handlers[0]?.letGo?.()
    assert.ok(isFencedOut(signal()?.reason))
    const renewals = host.waits.filter(({ delayMs }) => delayMs === 20_000)
    assert.deepEqual(renewals.map(({ cancelled }) => cancelled).at(-1), true)
    renewals.at(-1)?.callback()
    await settle()
    assert.deepEqual([host.waits.filter(({ delayMs }) => delayMs === 20_000).length, database.argsOf("job_heartbeat").length], [2, 2], "one that was on its way is the last")
})

test("a handler whose claim went to another worker is told so by its signal, once, and what it ends with is not judged", async () => {
    const { signal, alerts, calls, beat, stop } = await endless({ job_heartbeat: () => [], job_complete: () => [] })
    await beat(1)
    assert.ok(isFencedOut(signal()?.reason))
    assert.deepEqual(await stop(), { afterMs: 5000, reason: "held" })
    assert.deepEqual([calls().filter((name) => name === "job_park" || name === "job_fail"), alerts], [[], []])
})

test("what a handler ends with after its process let go is not the end of its job: it may have stopped halfway", async () => {
    const ends: Readonly<Record<string, () => Promise<void>>> = { returns: () => Promise.resolve(), throws: () => Promise.reject(new Error("Request was aborted.")) }
    for (const [name, end] of Object.entries(ends)) {
        const { runner, handlers, alerts, calls, host } = world()
        runner.add(new SpecProcessor(async (_job, signal) => {
            await new Promise((resolve) => { signal.addEventListener("abort", resolve) })
            await end()
        }))
        const running = runner.run(DELIVERY)
        await settle()
        await handlers[0]?.letGo?.()
        assert.deepEqual(await running, { afterMs: 5000, reason: "held" }, name)
        assert.deepEqual([calls(), alerts], [["job_take", "job_let_go"], []], `${name}: the start is given back, once`)
        assert.equal(host.waits.at(-1)?.cancelled, true)
    }
})

test("a claim that is answered after the process let go starts nothing and is not renewed", async () => {
    const { runner, handlers, calls, host } = world()
    let began = false
    runner.add(new SpecProcessor(() => { began = true; return Promise.resolve() }))
    const running = runner.run(DELIVERY)
    await handlers[0]?.letGo?.()
    assert.deepEqual(await running, { afterMs: 5000, reason: "held" })
    assert.deepEqual([began, calls()], [false, ["job_take", "job_let_go"]], "it counted a start as well")
    assert.ok(host.waits.every(({ cancelled }) => cancelled))
})

test("a process that has begun to stop sets nothing aside: what failed may have been cut off by the stop", async () => {
    const { runner, alerts, calls } = world()
    const failures = [new Error("Request was aborted."), PASSING]
    runner.add(new SpecProcessor(() => Promise.reject(failures.shift() ?? new Error("a third start"))))
    runner.onModuleDestroy()
    assert.deepEqual(await runner.run(DELIVERY), { afterMs: 5000, reason: "held" })
    assert.deepEqual([calls(), alerts], [["job_take", "job_let_go"], []])
    assert.equal((await runner.run(DELIVERY))?.reason, "ladder", "one that passes keeps its ladder")
})

test("the signal of a job that ended in time never fires", async () => {
    const { signal, handlers, calls, stop } = await endless()
    await stop()
    await handlers[0]?.letGo?.()
    assert.equal(signal()?.aborted, false)
    assert.ok(!calls().includes("job_let_go"))
})

test("a start that cannot be given back stays counted, and a stop waits no longer than two seconds for it", async () => {
    const away = await endless({ job_let_go: () => { throw new Error("away") } })
    await away.handlers[0]?.letGo?.()
    assert.deepEqual(away.events(), [JOBS_LOG_EVENTS.LetGoNotRecorded])
    assert.equal(away.signal()?.aborted, true)
    const silent = await endless()
    silent.database.silent = true
    const stopped = silent.handlers[0]?.letGo?.()
    await settle()
    assert.equal(silent.signal()?.aborted, true, "the handler is told at once")
    const { delayMs, callback } = silent.host.waits.at(-1) ?? {}
    assert.equal(delayMs, 2000)
    callback?.()
    await stopped
})

test("a long run that could not be told of is told of later, and its claim is renewed meanwhile", async () => {
    const { alerts, ears, events, database, beat, stop } = await endless()
    ears.deaf = true
    await beat(60)
    assert.deepEqual(events(), [JOBS_LOG_EVENTS.StillRunning, JOBS_LOG_EVENTS.AlertFailed])
    assert.equal(database.argsOf("job_long_alerted").length, 0)
    ears.deaf = false
    await beat(60)
    assert.equal(alerts.length, 1)
    assert.equal(database.argsOf("job_heartbeat").length, 120)
    await stop()
})

test("what runs very long in this process is read as the oldest of each kind, and a queue in which nothing does is there with 0", async () => {
    let read: () => readonly LongRunningJobs[] = () => []
    const { host, runner, handlers } = measuringLong((given) => { read = given })
    const ends: (() => void)[] = []
    runner.add(new SpecProcessor(() => new Promise((resolve) => { ends.push(resolve) })))
    runner.onModuleInit()
    const none = [{ queue: "mail", seconds: 0 }]
    assert.deepEqual(read(), none)
    const first = handlers[0]?.handle(DELIVERY)
    await settle()
    const beat = async (): Promise<void> => {
        host.pass(20_000)
        const due = host.waits.filter(({ cancelled }) => !cancelled).at(-1)
        due?.callback()
        await settle()
    }
    for (let beats = 0; beats < 59; beats += 1) await beat()
    assert.deepEqual(read(), none)
    await beat()
    host.pass(5000)
    assert.deepEqual(read(), [{ queue: "mail", job: "mail", seconds: 1205 }])
    ends.forEach((end) => { end() })
    await first
    assert.deepEqual(read(), none)
})
