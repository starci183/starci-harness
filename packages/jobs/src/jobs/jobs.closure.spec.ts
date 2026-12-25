import assert from "node:assert/strict"
import { test } from "node:test"
import { RecordingDatabase, RecordingHost } from "../../proof/queue-doubles.ts"
import { JobClosureService } from "./jobs.closure.ts"

const closed = { id: "1", queue: "mail", job: "mail", workspaceId: null, createdAt: new Date(0), belongs: {} }

test("the closed jobs are reported before the commit, and a report that fails closes none", async () => {
    const database = new RecordingDatabase({ queue_close_sent: () => [closed] })
    const closure = new JobClosureService({ manager: database.manager, schema: "app_jobs" }, new RecordingHost())
    const reported: unknown[] = []
    assert.equal(await closure.closeSent((jobs) => { reported.push(...jobs) }), 1)
    assert.deepEqual(reported, [closed])
    await assert.rejects(closure.closeSent(() => Promise.reject(new Error("no disk"))), /no disk/u)
    assert.deepEqual(database.transactions, ["committed", "rolled back"])
})
