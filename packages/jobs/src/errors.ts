import { DomainError } from "@starci/common"
import type { ErrorKind } from "@starci/common"

/** The codes of the jobs half and of the parts both halves share. */
export const JOBS_ERROR_CODES = {
    /** A write carried a fencing token that is no longer the job's: a newer worker owns it. */
    FencedOut: "JOBS_FENCED_OUT",
    /** A run key or an effect key could not be made: a part of it carries a separator. */
    RunKeyInvalid: "JOBS_RUN_KEY_INVALID",
    /** The payload of a delivery was refused by the guard of its job. */
    PayloadRefused: "JOBS_PAYLOAD_REFUSED",
    /** A step names an effect the declaration of its job does not. */
    EffectUndeclared: "JOBS_EFFECT_UNDECLARED",
    /** Two processors are registered for the same queue and job. */
    ProcessorDuplicate: "JOBS_PROCESSOR_DUPLICATE",
    /** A setting of the environment is malformed or contradicts another. */
    ConfigInvalid: "JOBS_CONFIG_INVALID",
    /** A scoped fenced write ran outside `fencedScope`: no job token is in force. */
    ScopeMissing: "JOBS_SCOPE_MISSING",
    /** Something of a job ran beside a fenced block that is part of the same transaction, or a block ended while one inside it still ran. */
    FenceParallel: "JOBS_FENCE_PARALLEL",
    /** A schema or function name is no plain database identifier. */
    SchemaNameInvalid: "JOBS_CONFIG_SCHEMA_NAME",
    /** The database lacks the migration this version of the package needs, or part of it. */
    SchemaOutdated: "JOBS_CONFIG_SCHEMA_OUTDATED",
    /** The database is ahead of this version of the package, and the migration says older versions cannot run on it. */
    SchemaTooNew: "JOBS_CONFIG_SCHEMA_TOO_NEW",
    /** The key of an effect is not `<jobId>:<effect>[:<part>]`. */
    EffectKeyInvalid: "JOBS_EFFECT_KEY_INVALID",
    /** An effect settled by a read has no read. */
    EffectConfirmMissing: "JOBS_EFFECT_CONFIRM_MISSING",
    /** An act was cut off before its result was known, and only a person may decide to act again. */
    EffectOutcomeUnknown: "JOBS_EFFECT_OUTCOME_UNKNOWN",
    /** A secret result needs a sealing key, and the app gave none or a malformed one. */
    EffectSealingKey: "JOBS_CONFIG_SEALING_KEY",
    /** The jobs of a restored database were to be closed, and the app has not said how its staff hear of them. */
    ClosedJobsUntold: "JOBS_CONFIG_CLOSED_JOBS",
    /** Two declarations of one job name different followers. */
    DeclarationDuplicate: "JOBS_DECLARATION_DUPLICATE",
    /** The app did not say yes when somebody asked to follow jobs, or names nobody who could. */
    FollowRefused: "JOBS_FOLLOW_REFUSED",
    /** Somebody asked to follow no chain, more than 20, or one no job can be in. */
    FollowInvalid: "JOBS_FOLLOW_INVALID",
    /** A person's word on a lost act is neither `made` nor `notMade`. */
    RetryOutcomeInvalid: "JOBS_RETRY_OUTCOME_INVALID",
    /** What the work of a job needs is full, and it has done nothing yet: the job waits without spending a try. */
    NotNow: "JOBS_NOT_NOW",
    /** The work asked to wait after it had begun an outside act, so its start is a failure like any other. */
    NotNowRefused: "JOBS_NOT_NOW_REFUSED",
} as const

/** One code of `JOBS_ERROR_CODES`. */
export type JobsErrorCode = (typeof JOBS_ERROR_CODES)[keyof typeof JOBS_ERROR_CODES]

/** How each code travels. */
export const JOBS_ERROR_KINDS: Readonly<Record<JobsErrorCode, ErrorKind>> = {
    JOBS_FENCED_OUT: "conflict",
    JOBS_RUN_KEY_INVALID: "internal",
    JOBS_PAYLOAD_REFUSED: "invalid",
    JOBS_EFFECT_UNDECLARED: "internal",
    JOBS_PROCESSOR_DUPLICATE: "internal",
    JOBS_CONFIG_INVALID: "invalid",
    JOBS_SCOPE_MISSING: "internal",
    JOBS_FENCE_PARALLEL: "internal",
    JOBS_CONFIG_SCHEMA_NAME: "internal",
    JOBS_CONFIG_SCHEMA_OUTDATED: "internal",
    JOBS_CONFIG_SCHEMA_TOO_NEW: "internal",
    JOBS_EFFECT_KEY_INVALID: "internal",
    JOBS_EFFECT_CONFIRM_MISSING: "internal",
    JOBS_EFFECT_OUTCOME_UNKNOWN: "unavailable",
    JOBS_CONFIG_SEALING_KEY: "internal",
    JOBS_CONFIG_CLOSED_JOBS: "internal",
    JOBS_DECLARATION_DUPLICATE: "internal",
    JOBS_FOLLOW_REFUSED: "forbidden",
    JOBS_FOLLOW_INVALID: "invalid",
    JOBS_RETRY_OUTCOME_INVALID: "invalid",
    JOBS_NOT_NOW: "unavailable",
    JOBS_NOT_NOW_REFUSED: "unavailable",
}

/** The coded error of the jobs half and of the schema check. */
export class JobsError extends DomainError<JobsErrorCode> {}

/** True when the job is no longer this worker's. */
export const isFencedOut = (cause: unknown): boolean => cause instanceof JobsError && cause.code === JOBS_ERROR_CODES.FencedOut
