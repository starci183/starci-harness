import type { JobsLogger } from "../host.ts"
import type { FlowAlert } from "./jobs.contracts.ts"
import { JOBS_LOG_EVENTS } from "./jobs.log-events.ts"
import type { FlowAlerts } from "./jobs.port.ts"

/** Whom to tell until the app says: the log. The payload stays out of it. */
export class LoggedFlowAlerts implements FlowAlerts {
    readonly #logger: JobsLogger

    constructor(logger: JobsLogger) {
        this.#logger = logger
    }

    raise(alert: FlowAlert): Promise<void> {
        const { jobId, flowKind, job, workspaceId, correlationId, resumeCount } = alert
        const fields = { jobId, queue: flowKind, job, workspaceId, correlationId, resumeCount }
        if (alert.kind === "flow-long") this.#logger.warn(JOBS_LOG_EVENTS.StillRunning, { ...fields, seconds: alert.seconds })
        else this.#logger.warn(alert.kind === "flow-given-up" ? JOBS_LOG_EVENTS.GivenUp : JOBS_LOG_EVENTS.Parked, { ...fields, failureClass: alert.failureClass, reason: alert.reason, triedAgain: alert.triedAgain, ...(alert.waitsFor === undefined ? {} : { waitsFor: alert.waitsFor }) })
        return Promise.resolve()
    }
}
