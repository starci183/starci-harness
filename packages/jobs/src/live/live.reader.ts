import { callFunction } from "../database.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import type { JobsStore } from "../schema-version.ts"
import type { JobFollowRequest, JobFrame } from "./live.contracts.ts"
import { frameOf, isTopic } from "./live.topic.ts"
import type { JobLive } from "./live.topic.ts"

/** The most chains one read and one stream take. A page with more follows those that are still open on it. */
export const FOLLOWED_ROOTS_MAX = 20

/** The most jobs one read answers. */
export const FOLLOWED_JOBS_MAX = 500

/** What a read of chains answers. */
export interface FollowedJobs {
    /** Where the jobs stand, those that are not over first and then the newest. */
    readonly jobs: readonly JobFrame[]
    /** True when there are more than one read answers. */
    readonly cut: boolean
}

/** Refuses what no stream and no read can answer: no chain, more than 20, or one no job can be in. */
export const assertFollowable = ({ principalId, roots }: Omit<JobFollowRequest, "caller">): void => {
    if (roots.length > 0 && roots.length <= FOLLOWED_ROOTS_MAX && roots.every((root) => isTopic({ principalId, root }))) return
    throw new JobsError({ code: JOBS_ERROR_CODES.FollowInvalid, params: { count: roots.length, most: FOLLOWED_ROOTS_MAX } })
}

/** Reads where the jobs of the chains of a principal stand; the principal is part of the question, so a foreign root answers nothing. */
export const readFollowed = async (store: JobsStore, { principalId, roots }: Omit<JobFollowRequest, "caller">): Promise<FollowedJobs> => {
    assertFollowable({ principalId, roots })
    const rows = await callFunction<{ readonly live: JobLive }>(store.manager, store.schema, "job_live_for", [principalId, [...roots], FOLLOWED_JOBS_MAX + 1])
    return { jobs: rows.slice(0, FOLLOWED_JOBS_MAX).map(({ live }) => frameOf(live)), cut: rows.length > FOLLOWED_JOBS_MAX }
}
