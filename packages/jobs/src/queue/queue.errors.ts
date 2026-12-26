import { DomainError } from "@starci/common"
import type { ErrorKind } from "@starci/common"

/** The codes of the queue half. */
export const QUEUE_ERROR_CODES = {
    /** Redis did not write the jobs to its append-only file in time, so their outbox rows stay waiting. */
    NotPersisted: "QUEUE_NOT_PERSISTED",
    /** Redis no longer holds a job it was just given: it restarted before the job reached its append-only file. */
    JobLost: "QUEUE_JOB_LOST",
    /** Redis did not answer in time: it is away, or the network to it is. */
    BrokerSilent: "QUEUE_BROKER_SILENT",
    /** What Redis holds is no envelope of this package. */
    MalformedMessage: "QUEUE_MALFORMED_MESSAGE",
    /** A name no queue can have: empty, longer than 200 characters, or with a `:`. */
    NameInvalid: "QUEUE_NAME_INVALID",
    /** A producer gave a request id that is empty, too long or holds unsafe characters. */
    CorrelationInvalid: "QUEUE_CORRELATION_INVALID",
    /** A producer gave an empty job name or a once key without a `:`. */
    DedupeKeyInvalid: "QUEUE_DEDUPE_KEY_INVALID",
} as const

/** One code of `QUEUE_ERROR_CODES`. */
export type QueueErrorCode = (typeof QUEUE_ERROR_CODES)[keyof typeof QUEUE_ERROR_CODES]

/** How each code travels. */
export const QUEUE_ERROR_KINDS: Readonly<Record<QueueErrorCode, ErrorKind>> = {
    QUEUE_NOT_PERSISTED: "unavailable",
    QUEUE_JOB_LOST: "unavailable",
    QUEUE_BROKER_SILENT: "unavailable",
    QUEUE_MALFORMED_MESSAGE: "internal",
    QUEUE_NAME_INVALID: "invalid",
    QUEUE_CORRELATION_INVALID: "invalid",
    QUEUE_DEDUPE_KEY_INVALID: "invalid",
}

/** The coded error of the queue half. */
export class QueueError extends DomainError<QueueErrorCode> {}

/** True when the job itself can never be given to Redis, however often it is tried. */
export const isRefusedJob = (cause: unknown): boolean => cause instanceof QueueError && (cause.code === QUEUE_ERROR_CODES.NameInvalid || cause.code === QUEUE_ERROR_CODES.CorrelationInvalid)
