import assert from "node:assert/strict"
import { test } from "node:test"
import { RecordingDatabase, RecordingHost } from "../../proof/queue-doubles.ts"
import { QUEUE_ERROR_CODES, QUEUE_ERROR_KINDS, QueueError } from "./queue.errors.ts"
import { QueueOutboxWriter } from "./queue.outbox.ts"

const refusedWith = (code: string) => (cause: unknown): boolean => cause instanceof QueueError && cause.code === code

const writer = (inserted = true): { readonly host: RecordingHost; readonly database: RecordingDatabase; readonly outbox: QueueOutboxWriter } => {
    const host = new RecordingHost()
    const database = new RecordingDatabase({ queue_write: () => [{ inserted }] })
    return { host, database, outbox: new QueueOutboxWriter({ schema: "app_jobs" }, host) }
}

test("a job is one row of the caller's transaction, due at once and named after its queue when nothing else is said", async () => {
    const { host, database, outbox } = writer()
    assert.equal(await outbox.write(database.manager, "orders.mail", { orderId: "1" }, { correlationId: "req-1" }), true)
    assert.deepEqual(database.argsOf("queue_write"), [["orders.mail", "orders.mail", "{\"orderId\":\"1\"}", host.at, "req-1", null, host.at, null, null]])
    assert.deepEqual(database.transactions, [], "it opens no transaction of its own")
})

test("a job carries its name, its once key, its due time, its serial key and its workspace", async () => {
    const { host, database, outbox } = writer(false)
    const notBefore = new Date("2026-02-01T00:00:00.000Z")
    const written = await outbox.write(database.manager, "orders", {}, { correlationId: "req-1", job: "ship", dedupeKey: "ship:1", notBefore, serialKey: "order-1", workspaceId: "w" })
    assert.equal(written, false, "the once key was there already")
    assert.deepEqual(database.argsOf("queue_write"), [["orders", "ship", "{}", host.at, "req-1", "ship:1", notBefore, "order-1", "w"]])
})

test("an unsafe request id, a name no queue can have, a once key without a colon and an empty job name are refused before any statement", async () => {
    const { database, outbox } = writer()
    for (const correlationId of ["", "a b", "x".repeat(129), "line\nbreak"])
        await assert.rejects(outbox.write(database.manager, "orders", {}, { correlationId }), refusedWith(QUEUE_ERROR_CODES.CorrelationInvalid))
    for (const queue of ["", "mail:send", "x".repeat(201)]) await assert.rejects(outbox.write(database.manager, queue, {}, { correlationId: "r" }), refusedWith(QUEUE_ERROR_CODES.NameInvalid))
    await assert.rejects(outbox.write(database.manager, "orders", {}, { correlationId: "r", dedupeKey: "plain" }), refusedWith(QUEUE_ERROR_CODES.DedupeKeyInvalid))
    await assert.rejects(outbox.write(database.manager, "orders", {}, { correlationId: "r", job: "" }), refusedWith(QUEUE_ERROR_CODES.DedupeKeyInvalid))
    assert.deepEqual(database.calls, [])
    assert.deepEqual(Object.keys(QUEUE_ERROR_KINDS).sort(), Object.values(QUEUE_ERROR_CODES).sort())
})
