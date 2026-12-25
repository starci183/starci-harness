import { defineJob, type JobDefinition } from "@modules/platform/jobs"
import { isRecord } from "@modules/platform/primitives"

/** The queue name: the contract between the producer and the processor of the job. */
export const @@queueUpper@@_QUEUE = "@@queue@@"

/** The payload of one @@queue@@ job: ids only. */
export interface @@Queue@@Payload {
    /** Id of what the job is about; the same id is one job. */
    readonly id: string
}

/** True when the value is a payload of a @@queue@@ job; one it refuses is set aside at once. */
export const is@@Queue@@Payload = (payload: unknown): payload is @@Queue@@Payload =>
    isRecord(payload) && typeof payload["id"] === "string" && payload["id"] !== ""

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
