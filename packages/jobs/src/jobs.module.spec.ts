import "reflect-metadata"
import assert from "node:assert/strict"
import { test } from "node:test"
import { Global, Module } from "@nestjs/common"
import type { DynamicModule } from "@nestjs/common"
import { Test } from "@nestjs/testing"
import { RecordingFactory } from "../test/queue-doubles.ts"
import { DEFAULT_HOST, hostProvider, JOBS_HOST } from "./host.ts"
import { HubFrames, NO_FRAMES } from "./live/live.frames.ts"
import type { JobFollow } from "./live/live.follow.ts"
import { JOB_FOLLOW, JOB_FRAMES } from "./live/live.tokens.ts"
import { JOBS_ERROR_CODES, JobsError } from "./errors.ts"
import { MemoryHub } from "../test/live-doubles.ts"
import { EFFECTS, FLOW_ALERTS, JOB_CLAIMS, JOB_CLOSURE, JOB_PROCESSOR_REGISTRY, JOB_PROGRESS, JOB_PRUNE, JOB_RETRIES } from "./jobs/jobs.tokens.ts"
import { LoggedFlowAlerts } from "./jobs/jobs.alerts.ts"
import type { JobClosureService } from "./jobs/jobs.closure.ts"
import { JobPruneService } from "./jobs/jobs.prune.ts"
import { JobsModule } from "./jobs.module.ts"
import type { JobsClientOptions, JobsWorkerOptions } from "./jobs.module.ts"
import { QUEUE_FACTORY } from "./queue/queue.tokens.ts"
import { QUEUE_OUTBOX, QUEUE_TRANSPORT } from "./queue/index.ts"
import { JOBS_FUNCTIONS, JOBS_SCHEMA_VERSION } from "./schema-version.ts"

class DatabaseModule {
    readonly kind = "database"
}
Global()(DatabaseModule)
Module({})(DatabaseModule)

const asked: string[] = []
/** A connection whose schema is complete and whose functions answer nothing. */
const manager = {
    query: (sql: string, [signatures]: readonly unknown[] = []): Promise<unknown[]> => {
        asked.push(sql)
        if (sql.includes("to_regprocedure")) return Promise.resolve((signatures as string[]).map((signature) => ({ signature })))
        return Promise.resolve(sql.includes("jobs_schema_version") ? [{ version: JOBS_SCHEMA_VERSION, runs_from: 1 }] : [])
    },
    transaction: (work: (tx: unknown) => Promise<unknown>): Promise<unknown> => work(manager),
}
const raised = { raise: (): Promise<void> => Promise.resolve() }
const written: unknown[] = []
const items = { write: (jobs: unknown): Promise<void> => { written.push(jobs); return Promise.resolve() } }
const database: DynamicModule = { module: DatabaseModule, providers: [{ provide: "MANAGER", useValue: manager }, { provide: "ALERTS", useValue: raised }, { provide: "ITEMS", useValue: items }, { provide: "HUB", useValue: new MemoryHub() }, { provide: "ACCESS", useValue: { mayFollow: () => Promise.resolve(true) } }], exports: ["MANAGER", "ALERTS", "ITEMS", "HUB", "ACCESS"] }

const WORKER: JobsWorkerOptions = {
    connection: "MANAGER",
    schema: "app_jobs",
    redis: { host: "redis", port: 6379, db: 0, prefix: "app" },
    relay: { intervalMs: 60_000, batch: 10 },
    queues: { concurrency: 1 },
    worker: { id: "w", leaseMs: 60_000, build: "b1" },
}

test("a worker has every port, and starts its own sweep on its schedule", async () => {
    const factory = new RecordingFactory()
    const module = await Test.createTestingModule({ imports: [database, JobsModule.register(WORKER)] }).overrideProvider(QUEUE_FACTORY).useValue(factory).compile()
    for (const token of [JOB_CLAIMS, JOB_PROGRESS, JOB_PROCESSOR_REGISTRY, QUEUE_OUTBOX, QUEUE_TRANSPORT, EFFECTS]) assert.ok(module.get<object>(token, { strict: false }))
    assert.ok(module.get<object>(FLOW_ALERTS, { strict: false }) instanceof LoggedFlowAlerts)
    await module.init()
    assert.deepEqual(factory.workers.map(({ name }) => name), ["platform.jobs.sweep"])
    assert.deepEqual(factory.queueNamed("platform.jobs.sweep").upserts.map(({ id }) => id), ["parked-jobs:sweep"])
    await module.close()
})

test("both modes follow jobs, with the hub and the access the app names; without access nobody may", async () => {
    const request = { caller: {}, principalId: "anna", roots: ["order-1"] }
    const open = async (options: Partial<JobsClientOptions>): Promise<readonly [unknown, unknown]> => {
        const module = await Test.createTestingModule({ imports: [database, JobsModule.register({ mode: "client", connection: "MANAGER", schema: "app_jobs", ...options })] }).compile()
        const refused: unknown = await module.get<JobFollow>(JOB_FOLLOW, { strict: false }).assertMayFollow(request).then(() => undefined, (cause: unknown) => cause)
        return [module.get(JOB_FRAMES, { strict: false }), refused instanceof JobsError ? refused.code : refused]
    }
    assert.deepEqual(await open({}), [NO_FRAMES, JOBS_ERROR_CODES.FollowRefused])
    assert.deepEqual(await open({ hub: "HUB" }).then(([frames, refused]) => [frames instanceof HubFrames, refused]), [true, JOBS_ERROR_CODES.FollowRefused])
    assert.deepEqual(await open({ followAccess: "ACCESS" }), [NO_FRAMES, undefined])
    assert.deepEqual(await open({ hub: "HUB", followAccess: "ACCESS" }).then(([frames, refused]) => [frames instanceof HubFrames, refused]), [true, undefined])
    const worker = await Test.createTestingModule({ imports: [database, JobsModule.register({ ...WORKER, hub: "HUB", followAccess: "ACCESS" })] }).overrideProvider(QUEUE_FACTORY).useValue(new RecordingFactory()).compile()
    const ends: string[] = []
    const stream = await worker.get<JobFollow>(JOB_FOLLOW, { strict: false }).follow(request)
    stream.subscribe({ complete: () => ends.push("complete") })
    await worker.close()
    assert.deepEqual(ends, ["complete"], "a server that closes does not wait for the clients of its streams")
})

test("the alerts are the app's when it names them", async () => {
    const module = await Test.createTestingModule({ imports: [database, JobsModule.register({ ...WORKER, alerts: "ALERTS", isGlobal: true })] }).overrideProvider(QUEUE_FACTORY).useValue(new RecordingFactory()).compile()
    assert.equal(module.get<object>(FLOW_ALERTS, { strict: false }), raised)
})

test("the items of closed jobs are written by the app's provider when it names one, and the command refuses when it does not", async () => {
    const closureOf = async (more: object): Promise<JobClosureService> => {
        const module = await Test.createTestingModule({ imports: [database, JobsModule.register({ mode: "client", connection: "MANAGER", schema: "app_jobs", ...more })] }).compile()
        return module.get<JobClosureService>(JOB_CLOSURE, { strict: false })
    }
    const lines: string[] = []
    const output = { write: (line: string) => lines.push(line) }
    await (await closureOf({ closedJobs: "ITEMS" })).closeSentInto(output)
    assert.deepEqual([written.length, lines], [1, ["closed-jobs-done 0\n"]])
    await assert.rejects((await closureOf({})).closeSentInto(output), { code: "JOBS_CONFIG_CLOSED_JOBS" })
})

test("a client has no worker, no relay and no broker", async () => {
    const module = await Test.createTestingModule({ imports: [database, JobsModule.register({ mode: "client", connection: "MANAGER", schema: "app_jobs" })] }).compile()
    await module.init()
    for (const token of [QUEUE_OUTBOX, JOB_RETRIES]) assert.ok(module.get<object>(token, { strict: false }))
    for (const token of [QUEUE_TRANSPORT, JOB_PROCESSOR_REGISTRY]) assert.throws(() => module.get<object>(token, { strict: false }))
    await module.close()
})

test("a client that names further databases checks and prunes each, its own first, behind the one door", async () => {
    asked.length = 0
    const module = await Test.createTestingModule({ imports: [database, JobsModule.register({ mode: "client", connection: "MANAGER", schema: "a_jobs", alsoPrunes: [{ connection: "MANAGER", schema: "b_jobs" }] })] }).compile()
    await module.init()
    const prune = module.get<JobPruneService>(JOB_PRUNE, { strict: false })
    assert.ok(prune instanceof JobPruneService)
    await prune.prune()
    assert.deepEqual(asked.filter((sql) => /version|prune/u.test(sql)).map((sql) => /"(\w+)"\."(\w+)"/u.exec(sql)?.slice(1).join(".")), ["a_jobs.jobs_schema_version", "b_jobs.jobs_schema_version", "a_jobs.job_prune_by_kind", "b_jobs.job_prune_by_kind"])
    assert.ok(JOBS_FUNCTIONS.length > 20)
})

test("the host takes the parts the app names and the defaults for the rest", async () => {
    const clock = { now: () => new Date(0) }
    const module = await Test.createTestingModule({ providers: [{ provide: "CLOCK", useValue: clock }, hostProvider({ clock: "CLOCK" })] }).compile()
    const host = module.get<typeof DEFAULT_HOST>(JOBS_HOST)
    assert.equal(host.clock, clock)
    assert.equal(host.logger, DEFAULT_HOST.logger)
})

test("the defaults tell the time, wait, stop waiting, and pass work through", async () => {
    const { clock, timer, correlation, metrics, logger } = DEFAULT_HOST
    assert.ok(Math.abs(clock.now().getTime() - Date.now()) < 1000)
    let cancelled = true
    timer.schedule(() => { cancelled = false }, 1)()
    await new Promise<void>((resolve) => { timer.schedule(resolve, 5) })
    assert.ok(cancelled)
    assert.equal(correlation.run("req", () => 7), 7)
    metrics.pickedUp("mail", 1)
    metrics.backlog(() => Promise.resolve([]))
    logger.info("jobs.spec")
    logger.warn("jobs.spec", { a: 1 })
    logger.error("jobs.spec", new Error("e"))
    logger.error("jobs.spec", "text", { a: 1 })
})
