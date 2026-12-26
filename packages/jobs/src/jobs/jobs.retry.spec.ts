import assert from "node:assert/strict"
import { test } from "node:test"
import { definitionOf } from "../../test/jobs-declarations.ts"
import { JOB_ID } from "../../test/jobs-doubles.ts"
import { liveOf } from "../../test/live-doubles.ts"
import { RecordingDatabase, RecordingHost } from "../../test/queue-doubles.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import type { LiveRow } from "../live/live.frames.ts"
import { QueueOutboxWriter } from "../queue/queue.outbox.ts"
import type { JobRetryOptions } from "./jobs.port.ts"
import { JobRetriesService } from "./jobs.retry.ts"

const world = (rows: object[]) => {
    const host = new RecordingHost()
    const database = new RecordingDatabase({ job_retry: () => rows })
    const changed: (readonly LiveRow[])[] = []
    const retries = new JobRetriesService({ schema: "app_jobs" }, new QueueOutboxWriter({ schema: "app_jobs" }, host), host, { changed: (_, given) => { changed.push(given) } })
    return { host, database, changed, retries, tx: database.manager }
}

test("a press names the job by the once key of its declaration, or by its id, and says who pressed and what they know", async () => {
    const row = { answer: "started", id: JOB_ID, by_relay: true, live: liveOf() }
    const { host, database, changed, retries, tx } = world([row])
    assert.equal(await retries.retry(tx, definitionOf("mail", { resume: "person" }), {}, { by: "anna", outcome: "made" }), "started")
    assert.equal(await retries.retry(tx, definitionOf("export"), {}, { by: "anna" }), "started")
    assert.equal(await retries.retryById(tx, JOB_ID, { by: "ben" }), "started")
    assert.deepEqual(database.calls, [
        { name: "job_retry", args: [null, "mail", "mail", "mail:1", true, "anna", "made", host.at] },
        { name: "job_retry", args: [null, "export", "export", "export:1", false, "anna", null, host.at] },
        { name: "job_retry", args: [JOB_ID, null, null, null, null, "ben", null, host.at] },
    ])
    assert.deepEqual(changed, [[row], [row], [row]], "who follows it hears of it with the transaction of the caller")
    assert.deepEqual(database.transactions, [], "it opens none of its own")
})

test("a tick has no row for the relay, so a worker is asked to give it to the broker, in the same transaction", async () => {
    const { database, retries, tx } = world([{ answer: "started", id: JOB_ID, by_relay: false, live: null }])
    assert.equal(await retries.retryById(tx, JOB_ID, { by: "anna" }), "started")
    assert.deepEqual(database.argsOf("queue_write").map(([queue, job, payload]) => [queue, job, payload]), [["platform.jobs.sweep", "parked-jobs-sweep", JSON.stringify({ jobId: JOB_ID, by: "anna" })]])
})

test("an answer that started nothing writes nothing more", async () => {
    for (const answer of ["running", "done", "needs-outcome", "no-lost-act", "unknown-job"]) {
        const { database, retries, tx } = world([{ answer, id: JOB_ID, by_relay: false, live: null }])
        assert.equal(await retries.retryById(tx, JOB_ID, { by: "anna" }), answer)
        assert.deepEqual(database.calls.map(({ name }) => name), ["job_retry"])
    }
    assert.equal(await world([]).retries.retryById(world([]).tx, JOB_ID, { by: "anna" }), "unknown-job")
})

test("a word on a lost act that is neither of the two starts nothing: it would make an act again that was made", async () => {
    for (const outcome of ["Made", "", "not-made", null]) {
        const { database, retries, tx } = world([])
        const options = { by: "anna", outcome } as unknown as JobRetryOptions
        await assert.rejects(retries.retryById(tx, JOB_ID, options), (cause: unknown) => cause instanceof JobsError && cause.code === JOBS_ERROR_CODES.RetryOutcomeInvalid)
        assert.deepEqual(database.calls, [])
    }
})
