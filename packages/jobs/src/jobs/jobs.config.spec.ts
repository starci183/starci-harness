import assert from "node:assert/strict"
import { test } from "node:test"
import { JobsError } from "../errors.ts"
import { parseJobsConfig, parseJobsQueuesConfig } from "./jobs.config.ts"
import type { JobsEnv } from "./jobs.config.ts"

const envOf = (values: Readonly<Record<string, string>>): JobsEnv => ({ optional: (key) => values[key], duration: (key, fallbackMs) => (values[key] === undefined ? fallbackMs : Number(values[key])) })

test("a worker has a name, a lease and a build, or their defaults", () => {
    assert.deepEqual(parseJobsConfig(envOf({})), { id: "worker", leaseMs: 60_000, build: "unversioned" })
    assert.deepEqual(parseJobsConfig(envOf({ JOBS_WORKER_ID: "w1", JOBS_LEASE: "5", APP_BUILD_VERSION: "b1" })), { id: "w1", leaseMs: 5, build: "b1" })
})

test("the queues of a process are these, or all but those", () => {
    assert.deepEqual(parseJobsQueuesConfig(envOf({ JOBS_ONLY_QUEUES: "  " })), {})
    assert.deepEqual(parseJobsQueuesConfig(envOf({ JOBS_ONLY_QUEUES: "mail, orders" })), { only: ["mail", "orders"] })
    assert.deepEqual(parseJobsQueuesConfig(envOf({ JOBS_SKIP_QUEUES: "platform.jobs.sweep" })), { skip: ["platform.jobs.sweep"] })
    assert.throws(() => parseJobsQueuesConfig(envOf({ JOBS_ONLY_QUEUES: "Mail!" })), JobsError)
    assert.throws(() => parseJobsQueuesConfig(envOf({ JOBS_ONLY_QUEUES: "a", JOBS_SKIP_QUEUES: "b" })), JobsError)
})
