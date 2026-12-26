import { parseJobsConfig, parseJobsQueuesConfig, type JobRetentionPolicy, type JobsWorkerOptions } from "@starci/jobs"
import type { EnvSource } from "@modules/platform/config"

/** What a worker reads of its environment; the connection, its schema and the schedules are the app root's choice. */
export type JobsSettings = Pick<JobsWorkerOptions, "redis" | "relay" | "queues" | "worker">

/** How long finished jobs of a queue are kept: seconds in Redis, days in Postgres. A queue `kinds` does not name has the default window. */
export const JOB_RETENTION: JobRetentionPolicy = {
    default: { completedSeconds: 3600, failedSeconds: 86400, doneDays: 7 },
    kinds: {
        "platform.jobs.sweep": { completedSeconds: 600, failedSeconds: 86400, doneDays: 1 },
    },
}

/** Reads the jobs settings: the address of the declared Redis is required, its password comes from a mounted secret, the rest are tunables with literal defaults. */
export const parseJobsOptions = (env: EnvSource): JobsSettings => ({
    redis: {
        host: env.string("QUEUE_REDIS_HOST"),
        port: env.int("QUEUE_REDIS_PORT", 6379),
        db: env.int("QUEUE_REDIS_DB", 0),
        ...(env.has("QUEUE_REDIS_PASSWORD") ? { password: env.secret("QUEUE_REDIS_PASSWORD") } : {}),
        prefix: env.optional("QUEUE_PREFIX") ?? "queue",
    },
    relay: { intervalMs: env.duration("QUEUE_RELAY_INTERVAL", 200), batch: env.int("QUEUE_RELAY_BATCH", 200) },
    queues: { concurrency: env.int("QUEUE_CONCURRENCY", 5), ...parseJobsQueuesConfig(env) },
    worker: parseJobsConfig(env),
})
