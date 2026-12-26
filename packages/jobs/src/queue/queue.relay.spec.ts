import assert from "node:assert/strict"
import { setImmediate as turn } from "node:timers/promises"
import { test } from "node:test"
import { RecordingDatabase, RecordingHost, RecordingTransport } from "../../test/queue-doubles.ts"
import { QUEUE_LOG_EVENTS } from "./queue.log-events.ts"
import { FOLLOW_AFTER_MS, FOLLOW_EVERY_MS } from "./queue.policy.ts"
import { QueueRelay } from "./queue.relay.ts"

const ID = "00000000-0000-4000-8000-000000000001"
const due = new Date("2026-01-01T00:00:00.000Z")

const row = (id = ID, resumeCount = 0): object => ({ id, queue: "orders", job: "ship", payload: { n: 1 }, correlationId: "req-1", workspaceId: "w", notBefore: due, createdAt: due, resumeCount })

const world = (answers: Readonly<Record<string, () => unknown[]>> = {}, batch = 10) => {
    const host = new RecordingHost()
    const database = new RecordingDatabase(answers)
    const transport = new RecordingTransport()
    const kept: number[] = []
    const relay = new QueueRelay({ schema: "app_jobs", relay: { batch, intervalMs: 500 } }, database.manager, transport, { keepSchedulers: () => Promise.resolve(void kept.push(1)) }, host)
    return { host, database, transport, kept, relay }
}

test("the waiting rows are added under their row id and marked as sent, and Redis is asked for its file after that, outside the transaction", async () => {
    const { host, database, transport, relay } = world({ queue_waiting: () => [row(), row("00000000-0000-4000-8000-000000000002", 2)] })
    assert.equal(await relay.relay(), 2)
    assert.deepEqual(database.argsOf("queue_waiting"), [[10, host.at, 200]])
    assert.deepEqual(transport.steps, [`ensure ${ID}`, "ensure 00000000-0000-4000-8000-000000000002.r2", `persist ${ID},00000000-0000-4000-8000-000000000002.r2`])
    assert.deepEqual(transport.added[0], { queue: "orders", job: "ship", payload: { n: 1 }, correlationId: "req-1", workspaceId: "w", jobId: ID, dueAt: due.getTime() })
    assert.deepEqual(database.argsOf("queue_mark_sent"), [[[ID, "00000000-0000-4000-8000-000000000002"], host.at]])
    assert.deepEqual(database.transactions, ["committed"])
})

test("rows the broker refused stay waiting", async () => {
    const { database, transport, relay } = world({ queue_waiting: () => [row()] })
    transport.failAdd = true
    await assert.rejects(relay.relay())
    assert.deepEqual(database.argsOf("queue_mark_sent"), [])
    assert.deepEqual(database.transactions, ["rolled back"])
})

test("a row that can never be handed over is told of, counts as sent and holds up no other, nor the second look and the schedules", async () => {
    const other = "00000000-0000-4000-8000-000000000002"
    const { host, database, transport, kept, relay } = world({ queue_waiting: () => [row(), row(other)], queue_follow: () => [row(), row(other)] })
    transport.refused.add(ID)
    assert.equal(await relay.relay(), 3)
    assert.deepEqual(database.argsOf("queue_mark_sent"), [[[ID, other], host.at]])
    assert.deepEqual(host.lines.map(({ event, fields }) => [event, fields]), [1, 2].map(() => [QUEUE_LOG_EVENTS.RowRefused, { queue: "orders", jobId: ID }]))
    assert.deepEqual([transport.steps.filter((step) => step.startsWith("persist")), kept.length], [[`persist ${other}`], 1])
})

test("a job Redis lost before it wrote it down is handed over again at once, one time", async () => {
    const answers = [[row()]]
    const { host, transport, relay } = world({ queue_waiting: () => answers.shift() ?? [] })
    transport.lost.add(ID)
    await relay.relay()
    await turn()
    assert.deepEqual(transport.steps, [`ensure ${ID}`, `persist ${ID}`, `ensure ${ID}`])
    assert.deepEqual(host.lines, [{ level: "warn", event: QUEUE_LOG_EVENTS.HandedAgain, fields: { count: 1 } }])
})

test("while Redis does not say that it wrote the jobs down, each look asks again, until the open rows are asked for", async () => {
    const answers = [[row()]]
    const { host, database, transport, relay } = world({ queue_waiting: () => answers.shift() ?? [] })
    const look = async (): Promise<number> => {
        await relay.relay()
        await turn()
        return host.lines.filter(({ event }) => event === QUEUE_LOG_EVENTS.NotWritten).length
    }
    transport.failPersist = true
    assert.deepEqual([await look(), await look()], [1, 2])
    assert.deepEqual([host.lines[0]?.fields, database.transactions[0]], [{ count: 1 }, "committed"])
    transport.failPersist = false
    assert.equal(await look(), 2)
    assert.equal(transport.steps.at(-1), `persist ${ID}`)
    answers.push([row()])
    transport.failPersist = true
    assert.equal(await look(), 3)
    host.pass(FOLLOW_AFTER_MS)
    assert.deepEqual([await look(), await look()], [3, 3])
})

test("a look does not wait for the file of Redis, and a stop does", async () => {
    const answers = [[row()], [row("00000000-0000-4000-8000-000000000002")]]
    const { transport, relay } = world({ queue_waiting: () => answers.shift() ?? [] })
    let written = (): void => undefined
    transport.writing = new Promise((resolve) => { written = resolve })
    assert.deepEqual([await relay.relay(), await relay.relay()], [1, 1])
    let stopped = false
    const stopping = relay.beforeApplicationShutdown().then(() => { stopped = true })
    await turn()
    assert.equal(stopped, false)
    written()
    await stopping
    assert.deepEqual(transport.steps.filter((step) => step.startsWith("persist")), [`persist ${ID}`, "persist 00000000-0000-4000-8000-000000000002"])
})

test("an empty outbox adds nothing and marks nothing", async () => {
    const { database, transport, relay } = world()
    assert.equal(await relay.relay(), 0)
    assert.deepEqual(transport.steps, [])
    assert.deepEqual(database.argsOf("queue_mark_sent"), [])
})

test("an open row the broker lost is handed over again under the id of its last resume", async () => {
    const { host, database, transport, relay } = world({ queue_follow: () => [row(ID, 1)] })
    transport.holding = "added"
    assert.equal(await relay.relay(), 1)
    assert.deepEqual(database.argsOf("queue_follow"), [[10, host.at, new Date(host.at.getTime() - FOLLOW_AFTER_MS)]])
    assert.deepEqual(transport.steps, [`ensure ${ID}.r1`, `persist ${ID}.r1`])
    assert.deepEqual(host.lines, [{ level: "warn", event: QUEUE_LOG_EVENTS.HandedAgain, fields: { count: 1 } }])
    assert.deepEqual(database.argsOf("queue_end"), [])
})

test("an open row the broker still has to do is left to it, and an open row is never ended here", async () => {
    const { host, database, transport, relay } = world({ queue_follow: () => [row()] })
    await relay.relay()
    assert.deepEqual(transport.steps, [`ensure ${ID}`])
    assert.deepEqual([database.argsOf("queue_end"), host.lines], [[], []])
})

test("a Redis that does not say who works a queue is no queue without a worker, and the schedules are kept all the same", async () => {
    const { host, transport, kept, relay } = world({ queue_follow: () => [row()] })
    const look = async (): Promise<void> => {
        host.pass(FOLLOW_EVERY_MS)
        await relay.relay()
    }
    transport.worked = undefined
    await look()
    await look()
    assert.deepEqual([host.lines, kept.length], [[], 2])
    transport.worked = false
    await look()
    assert.deepEqual(host.lines, [], "the first look that is answered is the first")
})

test("a queue nobody works is told of from the second look on, until somebody works it", async () => {
    const { host, transport, relay } = world({ queue_follow: () => [row(), row("00000000-0000-4000-8000-000000000002")] })
    const look = async (): Promise<number> => {
        host.pass(FOLLOW_EVERY_MS)
        await relay.relay()
        return host.lines.filter(({ event }) => event === QUEUE_LOG_EVENTS.NoWorker).length
    }
    transport.worked = false
    assert.deepEqual([await look(), await look(), await look()], [0, 1, 2])
    transport.worked = true
    assert.equal(await look(), 2)
    transport.worked = false
    assert.equal(await look(), 2)
    assert.deepEqual(host.lines[0]?.fields, { queue: "orders" })
})

test("while Redis does not answer no transaction is opened", async () => {
    const { database, transport, relay } = world({ queue_waiting: () => [row()] })
    transport.silent = true
    await assert.rejects(relay.relay(), /no answer/u)
    assert.deepEqual([database.calls, database.transactions], [[], []])
})

test("the open rows are looked at after a pause, at once behind a whole batch, and the schedules with every look", async () => {
    const { host, database, kept, relay } = world({ queue_follow: () => (database.argsOf("queue_follow").length === 2 ? [row()] : []) }, 1)
    await relay.relay()
    await relay.relay()
    assert.equal(database.argsOf("queue_follow").length, 1)
    host.pass(FOLLOW_EVERY_MS)
    await relay.relay()
    assert.equal(database.argsOf("queue_follow").length, 2, "its pause is over, and it found a whole batch")
    await relay.relay()
    assert.equal(database.argsOf("queue_follow").length, 3)
    assert.equal(kept.length, 3)
})

test("the loop goes on at once after work, pauses on an empty outbox and after a failure, and ends before the broker is closed", async () => {
    const answers = [() => [row()], () => [], () => { throw new Error("no database") }]
    const { host, transport, relay } = world({ queue_waiting: () => answers.shift()?.() ?? [] })
    relay.onApplicationBootstrap()
    while (host.waits.length < 1) await turn()
    assert.equal(answers.length, 1, "the second look followed the first at once")
    assert.equal(host.waits[0]?.delayMs, 500)
    host.waits[0].callback()
    while (host.waits.length < 2) await turn()
    assert.deepEqual(host.lines.map((line) => line.event), [QUEUE_LOG_EVENTS.RelayFailed])
    await relay.beforeApplicationShutdown()
    assert.equal(host.waits[1]?.cancelled, true)
    assert.equal(transport.steps.includes("close"), false)
    await relay.onApplicationShutdown()
    assert.equal(transport.steps.at(-1), "close")
})

test("a clock that is set back does not stop the second look for as long", async () => {
    const { host, database, relay } = world()
    await relay.relay()
    host.pass(-3_600_000)
    await relay.relay()
    assert.equal(database.argsOf("queue_follow").length, 2)
})
