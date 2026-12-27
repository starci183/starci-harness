import assert from "node:assert/strict"
import { test } from "node:test"
import { JOB_ID } from "../../test/jobs-doubles.ts"
import { RecordingDatabase } from "../../test/queue-doubles.ts"
import { JobStatesService } from "./jobs.states.ts"

const createdAt = new Date("2026-01-01T00:00:00.000Z")
const progress = { done: 1, total: 2, labelKey: "mail.half" }
const row = { job_id: JOB_ID, queue: "mail", job: "mail", state: "retrying", lease_expires_at: null, resume_count: 1, workspace_id: "w-1", payload: { n: 1 }, created_at: createdAt, progress, next_try_at: createdAt, put_back_since: null, put_back_reason: null, parked_since: null }
const state = { jobId: JOB_ID, queue: "mail", job: "mail", state: "retrying", leaseExpiresAt: null, resumeCount: 1, workspaceId: "w-1", payload: { n: 1 }, createdAt, progress, nextTryAt: createdAt }

test("a job is found by its id, by its once key and by a field of its payload", async () => {
    const database = new RecordingDatabase({ job_state_by_id: () => [{ ...row, dedupe_key: "mail:1" }], job_state: () => [row], jobs_state_for: () => [{ ...row, dedupe_key: null }] })
    const states = new JobStatesService({ manager: database.manager, schema: "app_jobs" })
    assert.deepEqual(await states.byJobId(JOB_ID), { ...state, dedupeKey: "mail:1" })
    assert.deepEqual(await states.byDedupeKey("mail:2"), { ...state, dedupeKey: "mail:2" })
    assert.deepEqual(await states.byPayload("mail", "orderId", "7"), [state])
    await states.byPayload("mail", "orderId", "7", true)
    assert.deepEqual(database.argsOf("jobs_state_for"), [["mail", "orderId", "7", false], ["mail", "orderId", "7", true]])
})

test("a job that is put back says since when and why", async () => {
    const database = new RecordingDatabase({ job_state: () => [{ ...row, put_back_since: createdAt, put_back_reason: "full" }] })
    const states = new JobStatesService({ manager: database.manager, schema: "app_jobs" })
    assert.deepEqual((await states.byDedupeKey("mail:1"))?.putBack, { since: createdAt, reason: "full" })
})

test("a job that stands says since when", async () => {
    const database = new RecordingDatabase({ job_state: () => [{ ...row, parked_since: createdAt }] })
    assert.equal((await new JobStatesService({ manager: database.manager, schema: "app_jobs" }).byDedupeKey("mail:1"))?.parkedSince, createdAt)
})

test("a job that is not there is null", async () => {
    const states = new JobStatesService({ manager: new RecordingDatabase().manager, schema: "app_jobs" })
    assert.equal(await states.byJobId(JOB_ID), null)
    assert.equal(await states.byDedupeKey("mail:1"), null)
})
