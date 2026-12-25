import { defineJob, type JobDefinition } from "@modules/platform/jobs"
import { @@queueUpper@@_QUEUE, is@@Queue@@Payload, type @@Queue@@Payload } from "./@@queue@@.contracts"

/** The @@queue@@ job: tried again on the background ladder, the same id once, and it writes no next job and does nothing outside yet. */
export const @@queueUpper@@_JOB: JobDefinition<@@Queue@@Payload> = defineJob<@@Queue@@Payload>({
    name: "@@queue@@",
    queue: @@queueUpper@@_QUEUE,
    ladder: "background",
    guard: is@@Queue@@Payload,
    onceKey: ({ id }) => `@@queue@@:${id}`,
    next: [],
    effects: [],
})
