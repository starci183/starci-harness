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

/**
 * The codes of a call that failed for a moment, read also in the causes of an error: `fetch` throws a bare `TypeError` and keeps them there. A connection that was refused, broke or took too
 * long, and a resolver that does not answer now. Not a name that does not exist, a host without a route, a certificate or an address that is wrong: below another error these are defects of
 * the setup until somebody shows otherwise.
 */
const MOMENTARY_CODES: ReadonlySet<string> = new Set([
    "ECONNREFUSED",
    "ECONNRESET",
    "ECONNABORTED",
    "EPIPE",
    "ETIMEDOUT",
    "EAI_AGAIN",
    "UND_ERR_CONNECT_TIMEOUT",
    "UND_ERR_HEADERS_TIMEOUT",
    "UND_ERR_BODY_TIMEOUT",
    "UND_ERR_SOCKET",
])

/** How many errors of a chain of causes are read at most. */
const MAX_CAUSES = 32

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

/** What an error names as its reasons: its cause, and each try of an `AggregateError`. */
const reasonsOf = (error: object): readonly unknown[] => {
    const tries: unknown = Reflect.get(error, "errors")
    const tried: readonly unknown[] = Array.isArray(tries) ? tries : []
    return [Reflect.get(error, "cause"), ...tried.slice(0, MAX_CAUSES)]
}

/** True when the error, or a reason below it, is a call that failed for a moment. What an error of the app or one with a class of its own has below it is its owner's to judge, and is not read. */
const isMomentary = (cause: object, domainError: DomainErrorBase): boolean => {
    // a set keeps its order and takes what is added while it is read, and an error that leads back to itself only once
    const read = new Set<object>([cause])
    for (const error of read) {
        if (MOMENTARY_CODES.has(stringField(error, "code") ?? "") || stringField(error, "name") === "TimeoutError") return true
        for (const reason of reasonsOf(error)) {
            if (read.size >= MAX_CAUSES) break
            if (typeof reason === "object" && reason !== null && !(reason instanceof domainError) && !isFailureClass(Reflect.get(reason, "failureClass"))) read.add(reason)
        }
    }
    return false
}

/**
 * The class of a failure, the one rule every consumer of a back end applies (a job runner, a pgmq consumer, an event runner): a
 * `failureClass` the error carries wins; an error of the app's domain family (an instance of `domainError`) is `config` when its code names a
 * configuration or connection and `input` otherwise; a dropped connection, a timeout, a database that is away or a lock conflict is
 * `transient`, also inside the query error that wraps it, and a call that failed for a moment also as the cause of another error;
 * anything else is `code`, a defect only a fix resolves.
 */
export const classifyFailure = (cause: unknown, domainError: DomainErrorBase): FailureClass => {
    if (typeof cause !== "object" || cause === null) return "code"
    const own: unknown = Reflect.get(cause, "failureClass")
    if (isFailureClass(own)) return own
    if (cause instanceof domainError) return CONFIG_CODE.test(stringField(cause, "code") ?? "") ? "config" : "input"
    return isPassing(cause) || isPassing(driverErrorOf(cause)) || isMomentary(cause, domainError) ? "transient" : "code"
}
