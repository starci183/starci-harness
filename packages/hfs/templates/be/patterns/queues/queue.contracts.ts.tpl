import { isRecord } from "@modules/platform/primitives"

/** The queue name: the contract between the producer and the processor of the job. */
export const @@queueUpper@@_QUEUE = "@@queue@@"

/** The payload of one @@queue@@ job: ids only. */
export interface @@Queue@@Payload {
    readonly id: string
}

/** Tells a payload of a @@queue@@ job; one it refuses is set aside at once. */
export const is@@Queue@@Payload = (payload: unknown): payload is @@Queue@@Payload =>
    isRecord(payload) && typeof payload.id === "string" && payload.id !== ""
