import type { JobDefinition } from "./jobs.definition.ts"
import type { JobStates } from "./jobs.port.ts"

interface Identity<P extends object> {
    readonly definition: JobDefinition<P>
    readonly payload: P
    readonly workspaceId: string | null
}

/** A read after commit. Retain jobId on a pending answer and pass it back on every subsequent read. */
export type JobObservation<P extends object, O> = Identity<P> & (
    | { readonly mode: "background" }
    | {
          readonly mode: "waited"
          readonly jobId?: string
          /** Read the authorized application result, without performing the job again. */
          readonly readResult: (jobId: string) => Promise<O>
      }
)

/** Only a waited job that has completed can supply an output. A parked job can still resume. */
export type JobObservationAnswer<O> =
    | { readonly status: "missing" }
    | { readonly status: "accepted" | "pending" | "parked" | "closed"; readonly jobId: string }
    | { readonly status: "done"; readonly jobId: string; readonly output: O }

/**
 * Observe a committed write once, including a replay under its original once key.
 * A pending answer lets the caller persist a wait and release its worker. Recheck on wake or recovery.
 */
export async function observeJob<P extends object, O>(
    states: Pick<JobStates, "byDedupeKey" | "byJobId">,
    request: JobObservation<P, O>,
): Promise<JobObservationAnswer<O>> {
    const { definition, payload, workspaceId } = request
    const key = definition.onceKey(payload)
    const pinned = request.mode === "waited" ? request.jobId : undefined
    const row = pinned === undefined ? await states.byDedupeKey(key) : await states.byJobId(pinned)
    if (row?.dedupeKey !== key || row.workspaceId !== workspaceId || row.queue !== definition.queue || row.job !== definition.name) {
        return { status: "missing" }
    }
    // The id of an outbox row stays a valid handle even if a first claim gives the job a different id.
    const jobId = pinned ?? row.jobId
    if (row.state === "parked" || row.state === "closed") return { status: row.state, jobId }
    if (request.mode === "background") return { status: "accepted", jobId }
    if (row.state !== "done") return { status: "pending", jobId }
    return { status: "done", jobId, output: await request.readResult(jobId) }
}
