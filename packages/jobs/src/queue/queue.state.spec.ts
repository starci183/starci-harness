import assert from "node:assert/strict"
import { test } from "node:test"
import { RecordingDatabase, RecordingHost, RecordingTransport } from "../../proof/queue-doubles.ts"
import type { JobsState } from "../host.ts"
import { QueueStateReader } from "./queue.state.ts"
import { QueueWorkers } from "./queue.workers.ts"

test("the read is handed over with the queues and schedules the process works", async () => {
    const host = new RecordingHost()
    const reads: (() => Promise<JobsState>)[] = []
    const full = { logger: host.logger, clock: host.clock, timer: host.timer, correlation: host.correlation, metrics: { ...host.metrics, state: (read: () => Promise<JobsState>): void => { reads.push(read) } } }
    const workers = new QueueWorkers({ schema: "app_jobs", queues: { concurrency: 1, skip: ["mail"], schedulers: [{ id: "clean", queue: "orders", everyMs: 60_000 }, { id: "night", queue: "mail", cron: "0 3 * * *" }] } }, new RecordingDatabase().manager, new RecordingTransport(), full)
    for (const queue of ["orders", "mail"]) workers.add({ queue, handle: () => Promise.resolve(undefined) })
    await workers.onApplicationBootstrap()
    assert.deepEqual(await reads[0]?.(), { queues: [{ queue: "orders", parked: 0, outboxPending: 0 }], schedules: [{ schedule: "clean", everySeconds: 60 }] })
})

test("a schedule without a queue of its own process asks nothing of the finished jobs", async () => {
    const database = new RecordingDatabase()
    await new QueueStateReader(database.manager, "app_jobs", new RecordingHost().clock).read(["orders"], [])
    assert.equal(database.calls.length, 2)
})

test("the rows become seconds and numbers, by the clock of the app", async () => {
    const host = new RecordingHost()
    const before = (seconds: number): Date => new Date(host.at.getTime() - seconds * 1000)
    const database = new RecordingDatabase({
        queue: () => [{ queue: "mail", pending: "2", pending_since: before(5), waiting_since: before(90) }],
        jobs: () => [{ queue: "mail", job: "digest", parked: "3", done_at: before(60) }],
    })
    const state = await new QueueStateReader(database.manager, "app_jobs", host.clock).read(["mail"], [{ id: "night", queue: "mail", job: "digest", cron: "0 3 * * *" }])
    assert.deepEqual(state, {
        queues: [{ queue: "mail", parked: 3, outboxPending: 2, outboxOldestSeconds: 5, oldestWaitingSeconds: 90 }],
        schedules: [{ schedule: "night", lastSuccessAt: before(60) }],
    })
})
