import assert from "node:assert/strict"
import { test } from "node:test"
import { RecordingFrames } from "../../test/live-doubles.ts"
import { RecordingDatabase, RecordingHost } from "../../test/queue-doubles.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import { JobClosureService } from "./jobs.closure.ts"
import type { ClosedJob } from "./jobs.contracts.ts"

const closed = { id: "1", queue: "mail", job: "mail", workspaceId: null, createdAt: new Date(0), dedupeKey: "mail:order-1", belongs: { orderId: "order-1" } }
/** What the function answers: the job, and where it stands for who follows it. */
const answered = { ...closed, live: { principalId: "anna", root: "order-1" } }

test("the closed jobs are reported before the commit, and a report that fails closes none", async () => {
    const database = new RecordingDatabase({ queue_close_sent: () => [answered] })
    const frames = new RecordingFrames()
    const closure = new JobClosureService({ manager: database.manager, schema: "app_jobs" }, new RecordingHost(), undefined, frames)
    const reported: unknown[] = []
    const inside: unknown[] = []
    assert.equal(await closure.closeSent((jobs, tx) => { reported.push(...jobs); inside.push(tx, database.transactions.length) }), 1)
    assert.deepEqual(reported, [closed])
    assert.deepEqual(frames.taken, [{ manager: database.manager, live: [answered.live] }], "who follows a job hears that it was closed")
    assert.deepEqual(inside, [database.manager, 0], "what it writes with `tx` is one commit with the closing")
    await assert.rejects(closure.closeSent(() => Promise.reject(new Error("no disk"))), /no disk/u)
    assert.deepEqual(database.transactions, ["committed", "rolled back"])
})

test("into an output it writes one line for each closed job, then their count, and no count when none could be closed", async () => {
    const database = new RecordingDatabase({ queue_close_sent: () => [answered] })
    const told: unknown[] = []
    const items = { write: (jobs: readonly ClosedJob[], tx: unknown): Promise<void> => { told.push([jobs, tx, database.transactions.length]); return Promise.resolve() } }
    const closure = new JobClosureService({ manager: database.manager, schema: "app_jobs" }, new RecordingHost(), items)
    const lines: string[] = []
    await closure.closeSentInto({ write: (line) => lines.push(line) })
    assert.deepEqual(lines, [`closed-job ${JSON.stringify(closed)}\n`, "closed-jobs-done 1\n"])
    assert.deepEqual(told, [[[closed], database.manager, 0]], "the app writes its items in the transaction of the closing")
    const full: string[] = []
    await assert.rejects(closure.closeSentInto({ write: (line) => { full.push(line); throw new Error("no disk") } }), /no disk/u)
    assert.equal(full.length, 1)
    assert.deepEqual(database.transactions, ["committed", "rolled back"])
})

test("into an output nothing is closed while the app has not said how its staff hear of it, or when its items cannot be written", async () => {
    const database = new RecordingDatabase({ queue_close_sent: () => [closed] })
    const store = { manager: database.manager, schema: "app_jobs" }
    const lines: string[] = []
    const output = { write: (line: string) => lines.push(line) }
    await assert.rejects(new JobClosureService(store, new RecordingHost()).closeSentInto(output), (cause: unknown) => {
        assert.ok(cause instanceof JobsError && cause.cause instanceof Error)
        assert.equal(cause.code, JOBS_ERROR_CODES.ClosedJobsUntold)
        assert.match(cause.cause.message, /`closedJobs` .*JobsModule\.register/u)
        return true
    })
    assert.deepEqual([database.calls, lines], [[], []], "the database is not even asked")
    await assert.rejects(new JobClosureService(store, new RecordingHost(), { write: () => Promise.reject(new Error("no such table")) }).closeSentInto(output), /no such table/u)
    assert.deepEqual([database.transactions, lines], [["rolled back"], []])
})
