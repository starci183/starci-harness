import assert from "node:assert/strict"
import { test } from "node:test"
import { RecordingHost } from "../../proof/queue-doubles.ts"
import { LoggedFlowAlerts } from "./jobs.alerts.ts"

test("a parked job is a line in the log, without its payload", async () => {
    const host = new RecordingHost()
    await new LoggedFlowAlerts(host.logger).raise({ kind: "flow-parked", jobId: "1", flowKind: "mail", job: "mail", workspaceId: null, failureClass: "code", reason: "broken", correlationId: "req-1", payload: { secret: "s" }, attempt: 1, resumeCount: 0, build: "b1", action: "resume" })
    assert.equal(host.lines.length, 1)
    assert.equal(host.lines[0]?.level, "warn")
    assert.equal("payload" in (host.lines[0].fields ?? {}), false)
})
