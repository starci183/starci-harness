import type { ClaimedJob } from "./jobs.contracts.ts"
import type { JobDefinition } from "./jobs.definition.ts"

/** The base of every processor. The runner claims the job, calls `process` and writes how it ended, so a processor holds only the work and never touches the job row. */
export abstract class FencedProcessor {
    /** The queue. */
    abstract readonly queue: string

    /** The job inside the queue. */
    abstract readonly job: string

    /** The declaration of the job. */
    abstract readonly definition: JobDefinition<object>

    /** Does the work; a throw ends this start, and the runner judges it. */
    abstract process(job: ClaimedJob): Promise<void>
}
