import { DomainError } from "@starci/common"
import type { ErrorKind } from "@starci/common"

/** The codes of this package. */
export const STEPS_ERROR_CODES = {
    /** A plan is not a plan: an id twice, a way back after no step. */
    PlanInvalid: "STEPS_PLAN_INVALID",
    /** A step needs a value that no step before it kept. */
    ValueMissing: "STEPS_VALUE_MISSING",
    /** The input or a kept value holds a secret this program knows. */
    ValueSecret: "STEPS_VALUE_SECRET",
    /** A kept value or the input holds bytes: they are no JSON, and no secret in them would be seen. */
    ValueBytes: "STEPS_VALUE_BYTES",
    /** Another run holds the machine. */
    RunBusy: "STEPS_RUN_BUSY",
    /** A program that a killed run had started is still at work. */
    ChildBusy: "STEPS_CHILD_BUSY",
    /** An earlier run left the machine half changed and must be ended first. */
    RunOpen: "STEPS_RUN_OPEN",
    /** There is no run at all yet. */
    RunNone: "STEPS_RUN_NONE",
    /** There is no such run. */
    RunUnknown: "STEPS_RUN_UNKNOWN",
    /** The run is over, so there is nothing to go on with. */
    RunOver: "STEPS_RUN_OVER",
    /** The run was begun by another version of the program, and its steps are not those of this one. */
    PlanChanged: "STEPS_PLAN_CHANGED",
    /** The run has no such step on the way it is on. */
    StepUnknown: "STEPS_STEP_UNKNOWN",
    /** The step was cut or failed in the middle, and only a person can say what the machine holds. */
    NeedsPerson: "STEPS_NEEDS_PERSON",
    /** The step ran without a failure, and the machine still says it is not done. */
    StepNotTaken: "STEPS_STEP_NOT_TAKEN",
    /** The journal of a run cannot be read. */
    JournalUnreadable: "STEPS_JOURNAL_UNREADABLE",
    /** The journal cannot be written (a full disk, a folder of somebody else), so no further step may run. */
    JournalUnwritable: "STEPS_JOURNAL_UNWRITABLE",
    /** The private folder of a run cannot be removed. */
    FolderStays: "STEPS_FOLDER_STAYS",
    /** A secret is needed, and neither the environment nor a person gave it. */
    SecretMissing: "STEPS_SECRET_MISSING",
    /** A secret is shorter than it may be. */
    SecretShort: "STEPS_SECRET_SHORT",
    /** The two times a new secret was typed differ. */
    SecretDiffers: "STEPS_SECRET_DIFFERS",
    /** The word that confirms a step was not typed. */
    WordMissing: "STEPS_WORD_MISSING",
    /** A lock cannot be made on this kind of system. */
    SystemUnsupported: "STEPS_SYSTEM_UNSUPPORTED",
    /** Something that is not a coded error was thrown: a fault of the program. */
    Unexpected: "STEPS_UNEXPECTED",
} as const

/** One code of `STEPS_ERROR_CODES`. */
export type StepsErrorCode = (typeof STEPS_ERROR_CODES)[keyof typeof STEPS_ERROR_CODES]

/** How each code travels. */
export const STEPS_ERROR_KINDS: Readonly<Record<StepsErrorCode, ErrorKind>> = {
    STEPS_PLAN_INVALID: "internal",
    STEPS_VALUE_MISSING: "internal",
    STEPS_VALUE_SECRET: "internal",
    STEPS_VALUE_BYTES: "internal",
    STEPS_RUN_BUSY: "conflict",
    STEPS_CHILD_BUSY: "conflict",
    STEPS_RUN_OPEN: "conflict",
    STEPS_RUN_NONE: "not-found",
    STEPS_RUN_UNKNOWN: "not-found",
    STEPS_RUN_OVER: "conflict",
    STEPS_PLAN_CHANGED: "conflict",
    STEPS_STEP_UNKNOWN: "not-found",
    STEPS_NEEDS_PERSON: "conflict",
    STEPS_STEP_NOT_TAKEN: "unavailable",
    STEPS_JOURNAL_UNREADABLE: "internal",
    STEPS_JOURNAL_UNWRITABLE: "unavailable",
    STEPS_FOLDER_STAYS: "unavailable",
    STEPS_SECRET_MISSING: "invalid",
    STEPS_SECRET_SHORT: "invalid",
    STEPS_SECRET_DIFFERS: "invalid",
    STEPS_WORD_MISSING: "invalid",
    STEPS_SYSTEM_UNSUPPORTED: "internal",
    STEPS_UNEXPECTED: "internal",
}

/** The one error class of this package. */
export class StepsError extends DomainError<StepsErrorCode> {}

/**
 * Says of an error that what it reports is for a moment (a service still starting, a network that did not answer), so the ladder of the step may try again. An
 * error that already says its class keeps it. The mark is the one of the whole family (`failureClass`), so an error marked by an app counts as well.
 */
export const asTransient = <E extends Error>(error: E): E => {
    if (!("failureClass" in error)) Object.defineProperty(error, "failureClass", { value: "transient", configurable: true, enumerable: false })
    return error
}

/** True for an error that says it is for a moment. */
export const isTransient = (error: unknown): boolean => typeof error === "object" && error !== null && "failureClass" in error && error.failureClass === "transient"

/**
 * The code an error of the system carries, such as `ENOENT`; null when it has none. It is told by what it carries and not by `instanceof Error`: a test runner
 * runs this code with an `Error` of its own, which those of Node's modules are not made from.
 */
export const systemCodeOf = (error: unknown): string | null => (typeof error === "object" && error !== null && "code" in error ? String(error.code) : null)
