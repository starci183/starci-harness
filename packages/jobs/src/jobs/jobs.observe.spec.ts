import assert from "node:assert/strict"
import { test } from "node:test"
import { JOB_ID } from "../../test/jobs-doubles.ts"
import { definitionOf } from "../../test/jobs-declarations.ts"
import { RecordingDatabase } from "../../test/queue-doubles.ts"
import { observeJob } from "../index.ts"
import type { JobState } from "./jobs.contracts.ts"
import { JobStatesService } from "./jobs.states.ts"

const request = { definition: definitionOf("render", { name: "pdf", ladder: "waited" }), payload: { id: 1 }, workspaceId: "w" }
const row = {
    job_id: JOB_ID, queue: "render", job: "pdf", workspace_id: "w", state: "queued", dedupe_key: "render:1",
    payload: { private: true }, created_at: new Date(0), lease_expires_at: null, resume_count: 0, progress: null, next_try_at: null,
    put_back_since: null, put_back_reason: null, parked_since: null,
}
const statesOf = (database: RecordingDatabase): JobStatesService => new JobStatesService({ manager: database.manager, schema: "app_jobs" })
const waited = { ...request, mode: "waited" as const, readResult: (): Promise<string> => Promise.reject(new Error("not done")) }

test("a committed background request returns an id only, independently of the retry ladder", async () => {
    const database = new RecordingDatabase({ job_state: () => [row] })
    assert.deepEqual(await observeJob(statesOf(database), { ...request, mode: "background" }), { status: "accepted", jobId: JOB_ID })
    assert.deepEqual(database.argsOf("job_state"), [["render:1"]])
})

test("a waited job yields its id immediately, resumes by that id and reads the application result only on completion", async () => {
    for (const state of ["queued", "running", "retrying"] satisfies JobState[]) {
        const database = new RecordingDatabase({ job_state: () => [{ ...row, state }], job_state_by_id: () => [{ ...row, state: "done" }] })
        const states = statesOf(database)
        const first = await observeJob(states, waited)
        assert.equal(first.status, "pending")
        assert.deepEqual(first, { status: "pending", jobId: JOB_ID })
        const result = await observeJob(states, { ...waited, jobId: first.jobId, readResult: id => Promise.resolve({ file: id }) })
        assert.deepEqual(result, { status: "done", jobId: JOB_ID, output: { file: JOB_ID } })
        assert.deepEqual(database.argsOf("job_state"), [["render:1"]])
        assert.deepEqual(database.argsOf("job_state_by_id"), [[JOB_ID]])
    }
})

test("a completion before the first read also works on the background retry ladder", async () => {
    const states = statesOf(new RecordingDatabase({ job_state: () => [{ ...row, state: "done" }] }))
    const result = await observeJob(states, { ...waited, definition: definitionOf("render", { name: "pdf" }), readResult: () => Promise.resolve(0) })
    assert.deepEqual(result, { status: "done", jobId: JOB_ID, output: 0 })
    await assert.rejects(observeJob(states, waited), /not done/u)
})

test("a parked or closed job is never reported as successful", async () => {
    for (const state of ["parked", "closed"]) {
        const states = statesOf(new RecordingDatabase({ job_state: () => [{ ...row, state }] }))
        assert.deepEqual(await observeJob(states, waited), { status: state, jobId: JOB_ID })
        assert.deepEqual(await observeJob(states, { ...request, mode: "background" }), { status: state, jobId: JOB_ID })
    }
})

test("missing and unrelated jobs disclose nothing and a lost id never falls back to a reused key", async () => {
    for (const other of [[], [{ ...row, queue: "other" }], [{ ...row, job: "other" }], [{ ...row, workspace_id: null }], [{ ...row, workspace_id: "elsewhere" }]]) {
        const states = statesOf(new RecordingDatabase({ job_state: () => other }))
        assert.deepEqual(await observeJob(states, waited), { status: "missing" })
    }
    for (const other of [[], [{ ...row, dedupe_key: "render:2" }], [{ ...row, dedupe_key: null }]]) {
        const database = new RecordingDatabase({ job_state_by_id: () => other })
        assert.deepEqual(await observeJob(statesOf(database), { ...waited, jobId: JOB_ID }), { status: "missing" })
        assert.deepEqual(database.argsOf("job_state"), [])
    }
})
