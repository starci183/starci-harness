import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"

/** What the package reads of the settings of an app. */
export interface JobsEnv {
    /** The text of a setting, or undefined. */
    optional(key: string): string | undefined
    /** A duration in milliseconds, or the fallback. */
    duration(key: string, fallbackMs: number): number
}

/** Who this worker is and how long it holds a job. */
export interface JobsConfig {
    /** The name kept on the jobs it claims, for whoever looks. */
    readonly workerId: string
    /** How long a claim lasts unless it is renewed, in milliseconds. */
    readonly leaseMs: number
    /** The build this process runs. */
    readonly build: string
}

/** Reads `JOBS_WORKER_ID`, `JOBS_LEASE` and `APP_BUILD_VERSION`, the build the image carries. */
export const parseJobsConfig = (env: JobsEnv): JobsConfig => ({
    workerId: env.optional("JOBS_WORKER_ID") ?? "worker",
    leaseMs: env.duration("JOBS_LEASE", 60_000),
    build: env.optional("APP_BUILD_VERSION") ?? "unversioned",
})

/** Which queues a process works. */
export interface JobsQueuesConfig {
    /** These and no other; absent: every one it has a processor for. */
    readonly onlyQueues?: readonly string[]
    /** Not these; absent: none is left out. */
    readonly skipQueues?: readonly string[]
}

const QUEUE_NAME = /^[a-z][a-z0-9._-]{0,63}$/u

const namesIn = (env: JobsEnv, key: string): readonly string[] | undefined => {
    const text = env.optional(key)?.trim() ?? ""
    if (text === "") return undefined
    const names = text.split(",").map((name) => name.trim())
    const bad = names.find((name) => !QUEUE_NAME.test(name))
    if (bad !== undefined) throw new JobsError({ code: JOBS_ERROR_CODES.ConfigInvalid, params: { key, value: bad } })
    return names
}

/** Reads `JOBS_ONLY_QUEUES` and `JOBS_SKIP_QUEUES`, names with commas between; the two together are refused, for one of them says it. */
export const parseJobsQueuesConfig = (env: JobsEnv): JobsQueuesConfig => {
    const onlyQueues = namesIn(env, "JOBS_ONLY_QUEUES")
    const skipQueues = namesIn(env, "JOBS_SKIP_QUEUES")
    if (onlyQueues !== undefined && skipQueues !== undefined) throw new JobsError({ code: JOBS_ERROR_CODES.ConfigInvalid, params: { key: "JOBS_SKIP_QUEUES", value: "JOBS_ONLY_QUEUES" } })
    return { ...(onlyQueues === undefined ? {} : { onlyQueues }), ...(skipQueues === undefined ? {} : { skipQueues }) }
}
