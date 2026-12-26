import type { ClaimedJob, JobDefinition } from "../src/index.ts"
import { FencedProcessor } from "../src/index.ts"
import { definitionOf } from "./jobs-declarations.ts"

/** The id of the job of the specs. */
export const JOB_ID = "00000000-0000-4000-8000-000000000001"

/** A claimed job; a spec names what matters to it. */
export const claimedJob = (more: Partial<ClaimedJob> = {}): ClaimedJob => ({
    jobId: JOB_ID,
    kind: "mail",
    job: "mail",
    workspaceId: "w-1",
    correlationId: "req-1",
    attempt: 1,
    resumeCount: 0,
    fencingToken: 3,
    currentStep: null,
    payload: { n: 1 },
    ...more,
})

/** The row `job_claim` answers for `claimedJob`. */
export const claimRow = (more: Readonly<Record<string, unknown>> = {}): object => ({
    outcome: "claimed",
    id: JOB_ID,
    fencing_token: "3",
    current_step: null,
    payload: { n: 1 },
    starts: 1,
    resume_count: 0,
    workspace_id: "w-1",
    lease_expires_at: null,
    failure_class: null,
    error: null,
    parked_build: null,
    ...more,
})

/** A processor whose work the spec gives. */
export class SpecProcessor extends FencedProcessor {
    readonly queue: string
    readonly job: string
    readonly definition: JobDefinition<object>
    readonly #work: (job: ClaimedJob, signal: AbortSignal) => Promise<void>

    constructor(work: (job: ClaimedJob, signal: AbortSignal) => Promise<void> = () => Promise.resolve(), definition: JobDefinition<object> = definitionOf("mail")) {
        super()
        this.queue = definition.queue
        this.job = definition.name
        this.definition = definition
        this.#work = work
    }

    process(job: ClaimedJob, signal: AbortSignal): Promise<void> {
        return this.#work(job, signal)
    }
}
