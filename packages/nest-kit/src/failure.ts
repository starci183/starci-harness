/**
 * The class of a flow failure (contexts/code/be/resilience/failure-class.yaml): `transient` is retried with backoff; `input`, `code` and `config` park the flow,
 * because a retry cannot help until the input, the code or the configuration changes.
 */
export type FailureClass = "transient" | "input" | "code" | "config"

/** The base class of the coded error family, `DomainError` of `@starci/common` (which an app's `platform/errors` re-exports), whose errors carry a stable `code`. */
export type DomainErrorBase = abstract new (...args: never[]) => Error

/** The system codes of a failure that a later attempt can outlive: a dropped or refused connection, a host that is gone for now, a timeout. */
const TRANSIENT_CODES: ReadonlySet<string> = new Set([
    "ECONNRESET",
    "ECONNREFUSED",
    "ECONNABORTED",
    "ETIMEDOUT",
    "EAI_AGAIN",
    "ENOTFOUND",
    "EHOSTUNREACH",
    "ENETUNREACH",
    "EPIPE",
])

/**
 * The SQLSTATEs of a database that cannot answer now and may answer later: no connection (class 08, but not 08P01, a protocol violation a defect
 * of ours sends), short of resources (class 53), shutting down, starting up or cancelling (class 57), a serialisation failure or a deadlock.
 */
const TRANSIENT_SQLSTATE = /^(?:08(?!P01)[0-9A-Z]{3}|53[0-9A-Z]{3}|57[0-9A-Z]{3}|40001|40P01)$/u

/** The whole sentences of the Postgres driver and its pool for a connection that is gone; it gives these errors no code, so the sentence is all there is. */
const GONE_CONNECTION: ReadonlySet<string> = new Set([
    "Connection terminated",
    "Connection terminated unexpectedly",
    "Connection terminated due to connection timeout",
    "timeout expired",
    "timeout exceeded when trying to connect",
    "Query read timeout",
    "Client has encountered a connection error and is not queryable",
    "Client was closed and is not queryable",
])

/** A domain code that names a missing or invalid configuration or connection of the app. */
const CONFIG_CODE = /_(?:CONFIG|CONNECTION)_/u

const FAILURE_CLASSES: ReadonlySet<string> = new Set(["transient", "input", "code", "config"])

const isFailureClass = (value: unknown): value is FailureClass => typeof value === "string" && FAILURE_CLASSES.has(value)

const stringField = (cause: object, field: string): string | undefined => {
    const value: unknown = Reflect.get(cause, field)
    return typeof value === "string" ? value : undefined
}

/** True when the error is one a later attempt can outlive: its code says so or, without a code, the sentence of the driver. */
const isPassing = (cause: object): boolean => {
    const code = stringField(cause, "code")
    if (code !== undefined) return TRANSIENT_CODES.has(code) || TRANSIENT_SQLSTATE.test(code)
    return GONE_CONNECTION.has(stringField(cause, "message") ?? "")
}

/** The driver error a query error of the ORM wraps, or the error itself. */
const driverErrorOf = (cause: object): object => {
    const wrapped: unknown = Reflect.get(cause, "driverError")
    return typeof wrapped === "object" && wrapped !== null ? wrapped : cause
}

/**
 * The class of a failure, the one rule every consumer of a back end applies (a job runner, a pgmq consumer, an event runner): a
 * `failureClass` the error carries wins; an error of the app's domain family (an instance of `domainError`) is `config` when its code names a
 * configuration or connection and `input` otherwise; a dropped connection, a timeout, a database that is away or a lock conflict is
 * `transient`, also inside the query error that wraps it;
 * anything else is `code`, a defect only a fix resolves.
 */
export const classifyFailure = (cause: unknown, domainError: DomainErrorBase): FailureClass => {
    if (typeof cause !== "object" || cause === null) return "code"
    const own: unknown = Reflect.get(cause, "failureClass")
    if (isFailureClass(own)) return own
    if (cause instanceof domainError) return CONFIG_CODE.test(stringField(cause, "code") ?? "") ? "config" : "input"
    return isPassing(cause) || isPassing(driverErrorOf(cause)) ? "transient" : "code"
}
