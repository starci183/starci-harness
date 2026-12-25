import assert from "node:assert/strict"
import { test } from "node:test"
import { RecordingHost } from "../../proof/queue-doubles.ts"
import { LoggedFlowAlerts } from "./jobs.alerts.ts"
import type { FlowAlert } from "./jobs.contracts.ts"
import { JOBS_LOG_EVENTS } from "./jobs.log-events.ts"

test("each kind of alert is a line of its own in the log, without the payload", async () => {
    const host = new RecordingHost()
    const alerts = new LoggedFlowAlerts(host.logger)
    const job = { jobId: "1", flowKind: "mail", job: "mail", workspaceId: null, correlationId: "req-1", payload: { secret: "s" }, attempt: 1, resumeCount: 0, build: "b1" }
    const parked = { ...job, failureClass: "code", reason: "broken", action: "resume" } as const
    const told: readonly FlowAlert[] = [{ ...parked, kind: "flow-parked", triedAgain: true }, { ...parked, kind: "flow-given-up", triedAgain: false }, { ...job, kind: "flow-long", seconds: 1200, action: "look" }]
    for (const alert of told) await alerts.raise(alert)
    assert.deepEqual(host.lines.map(({ level, event }) => [level, event]), [["warn", JOBS_LOG_EVENTS.Parked], ["warn", JOBS_LOG_EVENTS.GivenUp], ["warn", JOBS_LOG_EVENTS.StillRunning]])
    assert.ok(host.lines.every(({ fields }) => !("payload" in (fields ?? {}))))
})
