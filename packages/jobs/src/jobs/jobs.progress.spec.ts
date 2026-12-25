import assert from "node:assert/strict"
import { test } from "node:test"
import { claimedJob, JOB_ID } from "../../proof/jobs-doubles.ts"
import { RecordingDatabase, RecordingHost } from "../../proof/queue-doubles.ts"
import { JobsError } from "../errors.ts"
import { JobProgressService } from "./jobs.progress.ts"

test("progress is kept on the row of the job, under its token", async () => {
    const host = new RecordingHost()
    const database = new RecordingDatabase({ job_progress: () => [{}] })
    await new JobProgressService({ manager: database.manager, schema: "app_jobs" }, host).report(claimedJob(), 1, 4, "steps.read")
    assert.deepEqual(database.argsOf("job_progress"), [[JOB_ID, 3, '{"done":1,"total":4,"labelKey":"steps.read"}', host.at]])
})

test("a worker that lost its claim reports nothing", async () => {
    const progress = new JobProgressService({ manager: new RecordingDatabase().manager, schema: "app_jobs" }, new RecordingHost())
    await assert.rejects(progress.report(claimedJob(), 1, 4, "steps.read"), JobsError)
})
