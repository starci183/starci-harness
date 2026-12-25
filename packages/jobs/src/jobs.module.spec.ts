import "reflect-metadata"
import assert from "node:assert/strict"
import { test } from "node:test"
import { Global, Module } from "@nestjs/common"
import type { DynamicModule } from "@nestjs/common"
import { Test } from "@nestjs/testing"
import { RecordingFactory } from "../proof/queue-doubles.ts"
import { DEFAULT_HOST, hostProvider, JOBS_HOST } from "./host.ts"
import { EFFECTS, FLOW_ALERTS, JOB_CLAIMS, JOB_PROCESSOR_REGISTRY, JOB_PROGRESS, JOB_PRUNE } from "./jobs/jobs.tokens.ts"
import { LoggedFlowAlerts } from "./jobs/jobs.alerts.ts"
import { JobPruneService } from "./jobs/jobs.prune.ts"
import { JobsModule, JobsPruneModule } from "./jobs.module.ts"
import type { JobsWorkerOptions } from "./jobs.module.ts"
import { QUEUE_FACTORY } from "./queue/queue.tokens.ts"
import { QUEUE_OUTBOX, QUEUE_TRANSPORT } from "./queue/index.ts"
import { JOBS_FUNCTIONS } from "./schema-version.ts"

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
        return Promise.resolve(sql.includes("jobs_schema_version") ? [{ version: 1, runs_from: 1 }] : [])
    },
    transaction: (work: (tx: unknown) => Promise<unknown>): Promise<unknown> => work(manager),
}
const raised = { raise: (): Promise<void> => Promise.resolve() }
const database: DynamicModule = { module: DatabaseModule, providers: [{ provide: "MANAGER", useValue: manager }, { provide: "ALERTS", useValue: raised }], exports: ["MANAGER", "ALERTS"] }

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

test("the alerts are the app's when it names them", async () => {
    const module = await Test.createTestingModule({ imports: [database, JobsModule.register({ ...WORKER, alerts: "ALERTS", isGlobal: true })] }).overrideProvider(QUEUE_FACTORY).useValue(new RecordingFactory()).compile()
    assert.equal(module.get<object>(FLOW_ALERTS, { strict: false }), raised)
})

test("a client has no worker, no relay and no broker", async () => {
    const module = await Test.createTestingModule({ imports: [database, JobsModule.register({ mode: "client", connection: "MANAGER", schema: "app_jobs" })] }).compile()
    await module.init()
    assert.ok(module.get<object>(QUEUE_OUTBOX, { strict: false }))
    for (const token of [QUEUE_TRANSPORT, JOB_PROCESSOR_REGISTRY]) assert.throws(() => module.get<object>(token, { strict: false }))
    await module.close()
})

test("the prune alone cleans every store it is given, after it has checked each", async () => {
    asked.length = 0
    const stores = [{ connection: "MANAGER", schema: "a_jobs" }, { connection: "MANAGER", schema: "b_jobs" }]
    const module = await Test.createTestingModule({ imports: [database, JobsPruneModule.register({ stores })] }).compile()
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
