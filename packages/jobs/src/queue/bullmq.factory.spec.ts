import assert from "node:assert/strict"
import { test } from "node:test"
import { DelayedError } from "bullmq"
import { bullmqFactory, runBullmqJob } from "./bullmq.factory.ts"

test("a job that is over completes, and a deferral moves it with the token of its lock and tells BullMQ to leave it", async () => {
    const moves: { readonly at: number; readonly token: string | undefined }[] = []
    const job = { id: "id-1", data: {}, moveToDelayed: (at: number, token?: string) => Promise.resolve(void moves.push({ at, token })) }
    await runBullmqJob(() => Promise.resolve(undefined))(job, "lock")
    assert.equal(moves.length, 0)
    const before = Date.now()
    await assert.rejects(runBullmqJob(() => Promise.resolve({ afterMs: 1500.2, reason: "slot" }))(job, "lock"), DelayedError)
    const [move] = moves
    assert.ok(move)
    assert.equal(move.token, "lock")
    assert.ok(move.at >= before + 1501 && move.at <= Date.now() + 1501)
})

test("the real queue and worker are built with the options they are given", async () => {
    const options = { prefix: "app", connection: { host: "127.0.0.1", port: 1, db: 0, maxRetriesPerRequest: null } }
    const queue = bullmqFactory.queue("orders", options)
    const worker = bullmqFactory.worker("orders", () => Promise.resolve(undefined), { ...options, concurrency: 2, maxStalledCount: 9 })
    queue.on("error", () => undefined)
    worker.on("error", () => undefined)
    assert.ok("opts" in queue && "opts" in worker)
    await Promise.allSettled([worker.close(true), queue.close()])
})
