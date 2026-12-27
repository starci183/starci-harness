import assert from "node:assert/strict"
import { test } from "node:test"
import { RecordingDatabase, RecordingHost, RecordingTransport } from "../../test/queue-doubles.ts"
import type { JobsState } from "../host.ts"
import { QueueStateReader } from "./queue.state.ts"
import { UNWORKED_QUEUES } from "./queue.policy.ts"
import { QueueWorkers } from "./queue.workers.ts"

/** What a process says of the queues nobody works while no row is in one. */
const NOBODYS = { queue: UNWORKED_QUEUES, parked: 0, putBack: 0, outboxPending: 0 }

/** A broker in which some process works the queues named. */
const workedBy = (...queues: readonly string[]): { readonly asked: string[]; isWorked(queue: string): Promise<boolean> } => {
    const asked: string[] = []
    return {
        asked,
        isWorked: (queue) => {
            asked.push(queue)
            return Promise.resolve(queues.includes(queue))
        },
    }
}

test("the read is handed over with the queues and schedules the process works", async () => {
    const host = new RecordingHost()
    const reads: (() => Promise<JobsState>)[] = []
    const full = { logger: host.logger, clock: host.clock, timer: host.timer, correlation: host.correlation, metrics: { ...host.metrics, state: (read: () => Promise<JobsState>): void => { reads.push(read) } } }
    const workers = new QueueWorkers({ schema: "app_jobs", queues: { concurrency: 1, skip: ["mail"], schedulers: [{ id: "clean", queue: "orders", everyMs: 60_000 }, { id: "night", queue: "mail", cron: "0 3 * * *" }] } }, new RecordingDatabase().manager, new RecordingTransport(), full)
    for (const queue of ["orders", "mail"]) workers.add({ queue, handle: () => Promise.resolve(undefined) })
    await workers.onApplicationBootstrap()
    assert.deepEqual(await reads[0]?.(), { queues: [{ queue: "orders", parked: 0, putBack: 0, outboxPending: 0 }, NOBODYS], schedules: [{ schedule: "clean", everySeconds: 60 }] })
})

test("a schedule without a queue of its own process asks nothing of the finished jobs", async () => {
    const database = new RecordingDatabase()
    await new QueueStateReader(database.manager, "app_jobs", new RecordingHost(), workedBy()).read(["orders"], [])
    assert.equal(database.calls.length, 2)
})

test("the rows become seconds and numbers, by the clock of the app", async () => {
    const host = new RecordingHost()
    const before = (seconds: number): Date => new Date(host.at.getTime() - seconds * 1000)
    const database = new RecordingDatabase({
        queue: () => [{ queue: "mail", pending: "2", pending_since: before(5), waiting_since: before(90) }],
        jobs: () => [{ queue: "mail", job: "digest", parked: "3", put_back: "2", put_back_since: before(1200), done_at: before(60) }],
    })
    const state = await new QueueStateReader(database.manager, "app_jobs", host, workedBy()).read(["mail"], [{ id: "night", queue: "mail", job: "digest", cron: "0 3 * * *" }])
    assert.deepEqual(state, {
        queues: [{ queue: "mail", parked: 3, putBack: 2, outboxPending: 2, outboxOldestSeconds: 5, oldestWaitingSeconds: 90, putBackOldestSeconds: 1200 }, NOBODYS],
        schedules: [{ schedule: "night", lastSuccessAt: before(60) }],
    })
})

/** Rows of the own queue `mail`, of `orders`, which another process works, and of two queues nobody works. */
const mixed = (host: RecordingHost): RecordingDatabase => {
    const before = (seconds: number): Date => new Date(host.at.getTime() - seconds * 1000)
    return new RecordingDatabase({
        queue: () => [
            { queue: "mail", pending: "1", pending_since: before(5), waiting_since: before(5) },
            { queue: "orders", pending: "7", pending_since: before(900), waiting_since: before(900) },
            { queue: "removed", pending: "2", pending_since: before(400), waiting_since: before(400) },
            { queue: "forgotten", pending: "0", pending_since: null, waiting_since: before(700) },
        ],
        jobs: () => [{ queue: "orders", parked: "4", put_back: "0", put_back_since: null }, { queue: "removed", parked: "1", put_back: "1", put_back_since: before(30) }, { queue: "forgotten", parked: "2", put_back: "2", put_back_since: before(60) }],
    })
}

test("the rows of queues no process works are counted under one name, and those of another process are left to it", async () => {
    const host = new RecordingHost()
    const broker = workedBy("orders")
    const { queues } = await new QueueStateReader(mixed(host).manager, "app_jobs", host, broker).read(["mail"], [])
    assert.deepEqual(queues, [
        { queue: "mail", parked: 0, putBack: 0, outboxPending: 1, outboxOldestSeconds: 5, oldestWaitingSeconds: 5 },
        { queue: UNWORKED_QUEUES, parked: 3, putBack: 3, outboxPending: 2, outboxOldestSeconds: 400, oldestWaitingSeconds: 700, putBackOldestSeconds: 60 },
    ])
    assert.deepEqual(broker.asked.toSorted(), ["forgotten", "orders", "removed"])
})

test("a name no queue can have is worked by nobody, and the broker is not asked for it", async () => {
    const host = new RecordingHost()
    const broker = workedBy()
    const database = new RecordingDatabase({ jobs: () => [{ queue: "a:b", parked: "1", put_back: "0", put_back_since: null }] })
    const { queues } = await new QueueStateReader(database.manager, "app_jobs", host, broker).read([], [])
    assert.deepEqual(queues, [{ queue: UNWORKED_QUEUES, parked: 1, putBack: 0, outboxPending: 0 }])
    assert.deepEqual(broker.asked, [])
})

test("the rows of queues no process works are left out, not zero, while Redis does not say who works a queue", async () => {
    const host = new RecordingHost()
    const { queues } = await new QueueStateReader(mixed(host).manager, "app_jobs", host, { isWorked: () => Promise.resolve(undefined) }).read(["mail"], [])
    assert.deepEqual(queues.map(({ queue }) => queue), ["mail"])
})

test("a broker that fails or keeps silent takes nothing from the numbers of the own queues", async () => {
    const own = [{ queue: "mail", parked: 0, putBack: 0, outboxPending: 1, outboxOldestSeconds: 5, oldestWaitingSeconds: 5 }]
    const failed = new RecordingHost()
    assert.deepEqual((await new QueueStateReader(mixed(failed).manager, "app_jobs", failed, { isWorked: () => Promise.reject(new Error("no answer")) }).read(["mail"], [])).queues, own)
    const silent = new RecordingHost()
    const reading = new QueueStateReader(mixed(silent).manager, "app_jobs", silent, { isWorked: () => new Promise(() => undefined) }).read(["mail"], [])
    await new Promise((resolve) => { setTimeout(resolve, 20) })
    const [wait] = silent.waits
    assert.ok(wait !== undefined && wait.delayMs <= 1000)
    wait.callback()
    assert.deepEqual((await reading).queues, own)
})
