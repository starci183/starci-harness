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

    /**
     * Does the work; a throw ends this start, and the runner judges it. The signal fires when the job is no longer this worker's: another one has claimed it, or the process closes and has
     * waited long enough. From then on the claim is not renewed, so give the signal to what takes long, such as a `fetch`.
     * How the work ends after that, by a return or a throw, is not taken for the end of the job: it runs again.
     */
    abstract process(job: ClaimedJob, signal: AbortSignal): Promise<void>
}
