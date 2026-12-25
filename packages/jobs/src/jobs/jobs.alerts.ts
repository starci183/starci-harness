import type { JobsLogger } from "../host.ts"
import type { ParkedFlowAlert } from "./jobs.contracts.ts"
import { JOBS_LOG_EVENTS } from "./jobs.log-events.ts"
import type { FlowAlerts } from "./jobs.port.ts"

/** Whom to tell of a parked job until the app says: the log. The payload stays out of it. */
export class LoggedFlowAlerts implements FlowAlerts {
    readonly #logger: JobsLogger

    constructor(logger: JobsLogger) {
        this.#logger = logger
    }

    raise({ jobId, flowKind, job, workspaceId, failureClass, reason, correlationId, resumeCount }: ParkedFlowAlert): Promise<void> {
        this.#logger.warn(JOBS_LOG_EVENTS.Parked, { jobId, queue: flowKind, job, workspaceId, failureClass, reason, correlationId, resumeCount })
        return Promise.resolve()
    }
}
