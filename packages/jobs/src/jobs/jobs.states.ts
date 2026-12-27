import { callFunction } from "../database.ts"
import type { JobFrame } from "../live/live.contracts.ts"
import { readFollowed } from "../live/live.reader.ts"
import type { JobsStore } from "../schema-version.ts"
import type { JobProgressState, JobState, JobStateRow } from "./jobs.contracts.ts"
import type { JobStates } from "./jobs.port.ts"

/** What the state functions answer; `job_state` leaves the once key out, for its caller has it. */
interface StateRow {
    readonly job_id: string
    readonly queue: string
    readonly job: string
    readonly state: JobState
    readonly lease_expires_at: Date | null
    readonly resume_count: number
    readonly workspace_id: string | null
    readonly payload: object
    readonly created_at: Date
    readonly progress: JobProgressState | null
    readonly next_try_at: Date | null
    readonly put_back_since: Date | null
    readonly put_back_reason: string | null
    readonly parked_since: Date | null
    readonly dedupe_key?: string | null
}

const stateOf = (row: StateRow): JobStateRow => ({
    jobId: row.job_id,
    queue: row.queue,
    job: row.job,
    state: row.state,
    leaseExpiresAt: row.lease_expires_at,
    resumeCount: row.resume_count,
    workspaceId: row.workspace_id,
    payload: row.payload,
    createdAt: row.created_at,
    progress: row.progress,
    nextTryAt: row.next_try_at,
    ...(row.put_back_since === null ? {} : { putBack: { since: row.put_back_since, reason: row.put_back_reason ?? "" } }),
    ...(row.parked_since === null ? {} : { parkedSince: row.parked_since }),
    ...(typeof row.dedupe_key === "string" ? { dedupeKey: row.dedupe_key } : {}),
})

/** Reads how the jobs stand; it writes nothing. */
export class JobStatesService implements JobStates {
    readonly #store: JobsStore

    constructor(store: JobsStore) {
        this.#store = store
    }

    async byJobId(jobId: string): Promise<JobStateRow | null> {
        return (await this.#read("job_state_by_id", [jobId]))[0] ?? null
    }

    async byDedupeKey(dedupeKey: string): Promise<JobStateRow | null> {
        const [found] = await this.#read("job_state", [dedupeKey])
        return found === undefined ? null : { ...found, dedupeKey }
    }

    byPayload(queue: string, field: string, value: string, includeDone = false): Promise<readonly JobStateRow[]> {
        return this.#read("jobs_state_for", [queue, field, value, includeDone])
    }

    async byRoots(principalId: string, roots: readonly string[]): Promise<readonly JobFrame[]> {
        return (await readFollowed(this.#store, { principalId, roots })).jobs
    }

    async #read(name: string, args: readonly unknown[]): Promise<readonly JobStateRow[]> {
        return (await callFunction<StateRow>(this.#store.manager, this.#store.schema, name, args)).map(stateOf)
    }
}
