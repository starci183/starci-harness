import assert from "node:assert/strict"
import { test } from "node:test"
import { RecordingDatabase, RecordingHost } from "../../proof/queue-doubles.ts"
import { JobPruneService } from "./jobs.prune.ts"

const answering = (batches: number[]) => new RecordingDatabase({ job_prune_by_kind: () => [{ queue_rows: "3", job_rows: String(batches.shift() ?? 0), effect_rows: "1" }] })

test("each store is cleaned in batches until one is not full, and the counts are summed", async () => {
    const host = new RecordingHost()
    const [first, second] = [answering([2000, 2000, 5]), answering([0])]
    const prune = new JobPruneService([{ manager: first.manager, schema: "a" }, { manager: second.manager, schema: "b" }], host, { default: { completedSeconds: 1, failedSeconds: 1, doneDays: 7 }, kinds: { mail: { completedSeconds: 1, failedSeconds: 1, doneDays: 2 } } })
    assert.deepEqual(await prune.prune(), { queueRows: 12, jobRows: 4005, effectRows: 4 })
    assert.equal(first.calls.length, 3)
    assert.deepEqual(second.argsOf("job_prune_by_kind"), [[host.at, 2000, '{"defaultDays":7,"days":{"mail":2}}']])
})

test("a run ends even when there is always more", async () => {
    const database = new RecordingDatabase({ job_prune_by_kind: () => [{ queue_rows: "0", job_rows: "2000", effect_rows: "0" }] })
    await new JobPruneService([{ manager: database.manager, schema: "a" }], new RecordingHost()).prune()
    assert.equal(database.calls.length, 500)
})
