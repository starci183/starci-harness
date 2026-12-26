import { DomainError, isRecord } from "@starci/common"
import type { ErrorKind } from "@starci/common"

/** The wire codes of Kubernetes; the app maps each to its own error family (BE-ERROR) at the glue. */
export const KUBERNETES_ERROR_CODES = {
    /** The module is registered with `connection: { kind: "off" }`: this environment has no cluster. */
    Off: "KUBERNETES_OFF",
    /** The connection settings cannot work: no kubeconfig context of that name, no namespace for an in-cluster pod. */
    ConfigInvalid: "KUBERNETES_CONFIG_INVALID",
    /** The request was refused before the API was called: a name, label, image, quantity or limit breaks a rule. */
    SpecInvalid: "KUBERNETES_SPEC_INVALID",
    /** The API refused the request as malformed or invalid (HTTP 400 or 422). */
    Rejected: "KUBERNETES_REJECTED",
    /** The service account of this component may not do this (HTTP 401 or 403). */
    Forbidden: "KUBERNETES_FORBIDDEN",
    /** The object does not exist (HTTP 404), or a Job has no pod yet. */
    NotFound: "KUBERNETES_NOT_FOUND",
    /** The object exists already or changed meanwhile (HTTP 409). */
    Conflict: "KUBERNETES_CONFLICT",
    /** The API throttled the request (HTTP 429). */
    RateLimited: "KUBERNETES_RATE_LIMITED",
    /** One API request did not answer within `requestTimeoutMs` (or the API answered 408 or 504). */
    Timeout: "KUBERNETES_TIMEOUT",
    /** A Job did not finish within the `timeoutMs` of `wait`; the Job keeps running. */
    WaitTimeout: "KUBERNETES_WAIT_TIMEOUT",
    /** The API could not be reached or failed on its side (a refused or dropped connection, HTTP 5xx). */
    Unavailable: "KUBERNETES_UNAVAILABLE",
    /** A watch handler threw or rejected; the watch goes on and the error reaches its `onError`. */
    HandlerFailed: "KUBERNETES_HANDLER_FAILED",
    /** The stream given to `exec` as stdin broke, so the program got a part of its input at most. */
    StdinFailed: "KUBERNETES_STDIN_FAILED",
    /** A Job of the fixed name stands and failed; `whenFailed: "replace"` starts it anew. */
    JobFailed: "KUBERNETES_JOB_FAILED",
    /** A failure this package does not know. */
    Unknown: "KUBERNETES_UNKNOWN",
} as const

/** A wire code of Kubernetes. */
export type KubernetesErrorCode = (typeof KUBERNETES_ERROR_CODES)[keyof typeof KUBERNETES_ERROR_CODES]

/** How a code travels, in the vocabulary of the harness back end's `ErrorKind`. */
export type KubernetesErrorKind = Extract<ErrorKind, "invalid" | "forbidden" | "not-found" | "conflict" | "rate-limited" | "unavailable" | "internal">

/** The kind each code travels as. */
export const KUBERNETES_ERROR_KINDS: Readonly<Record<KubernetesErrorCode, KubernetesErrorKind>> = {
    KUBERNETES_OFF: "unavailable",
    KUBERNETES_CONFIG_INVALID: "internal",
    KUBERNETES_SPEC_INVALID: "invalid",
    KUBERNETES_REJECTED: "invalid",
    KUBERNETES_FORBIDDEN: "forbidden",
    KUBERNETES_NOT_FOUND: "not-found",
    KUBERNETES_CONFLICT: "conflict",
    KUBERNETES_RATE_LIMITED: "rate-limited",
    KUBERNETES_TIMEOUT: "unavailable",
    KUBERNETES_WAIT_TIMEOUT: "unavailable",
    KUBERNETES_UNAVAILABLE: "unavailable",
    KUBERNETES_HANDLER_FAILED: "internal",
    KUBERNETES_JOB_FAILED: "conflict",
    KUBERNETES_STDIN_FAILED: "internal",
    KUBERNETES_UNKNOWN: "internal",
}

/** What a `KubernetesError` is built from beside its code. */
export interface KubernetesErrorInit {
    /** The failure that caused this one; never set for a Secret operation, whose cause may echo a value. */
    readonly cause?: unknown
    /** The API's own words (its Status message) or the rule a request broke; never a Secret value. */
    readonly detail?: string
    /** The HTTP status the API answered, when it answered. */
    readonly status?: number
    /** Non-secret context (the operation, the namespace, the object name, the field); never a value of a Secret. */
    readonly context?: Readonly<Record<string, unknown>>
}

/** The one error class of Kubernetes, a `DomainError` of `@starci/common`: a wire code, the kind it travels as, the API's words and non-secret context. */
export class KubernetesError extends DomainError<KubernetesErrorCode> {
    readonly kind: KubernetesErrorKind
    /** The API's own words or the rule a request broke, one line; empty for a Secret operation. */
    readonly detail: string
    /** The HTTP status the API answered, or null when it did not answer. */
    readonly status: number | null
    /** Non-secret context; never a value of a Secret. */
    readonly context: Readonly<Record<string, unknown>>

    constructor(code: KubernetesErrorCode, init: KubernetesErrorInit = {}) {
        super(init.cause === undefined ? { code } : { code, cause: init.cause })
        this.kind = KUBERNETES_ERROR_KINDS[code]
        this.detail = init.detail ?? ""
        this.status = init.status ?? null
        this.context = init.context ?? {}
    }
}

/** The codes of a failure that a later try may not meet: the API was not reached, did not answer, or asked to be left alone for now. */
const TRANSIENT: ReadonlySet<string> = new Set([KUBERNETES_ERROR_CODES.Unavailable, KUBERNETES_ERROR_CODES.Timeout, KUBERNETES_ERROR_CODES.RateLimited])

/** True for a failure that a later try may not meet. */
export const isTransient = (error: unknown): boolean => error instanceof KubernetesError && TRANSIENT.has(error.code)

/** The system codes of a request that was not answered in time. */
const TIMEOUT_CODES: ReadonlySet<string> = new Set(["ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"])

/** A refusal of the request itself, before any API call. */
export const invalidSpec = (detail: string, context: Readonly<Record<string, unknown>> = {}): KubernetesError =>
    new KubernetesError(KUBERNETES_ERROR_CODES.SpecInvalid, { detail, context })

/** The code an HTTP status the API answered maps to. */
export const codeOfStatus = (status: number): KubernetesErrorCode => {
    if (status === 401 || status === 403) return KUBERNETES_ERROR_CODES.Forbidden
    if (status === 404 || status === 410) return KUBERNETES_ERROR_CODES.NotFound
    if (status === 409) return KUBERNETES_ERROR_CODES.Conflict
    if (status === 429) return KUBERNETES_ERROR_CODES.RateLimited
    if (status === 408 || status === 504) return KUBERNETES_ERROR_CODES.Timeout
    if (status === 400 || status === 422) return KUBERNETES_ERROR_CODES.Rejected
    if (status >= 500) return KUBERNETES_ERROR_CODES.Unavailable
    return KUBERNETES_ERROR_CODES.Unknown
}

const NETWORK_CODES: ReadonlySet<string> = new Set(["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH", "EPIPE", "ECONNABORTED", "UND_ERR_SOCKET", "CERT_HAS_EXPIRED", "DEPTH_ZERO_SELF_SIGNED_CERT", "UNABLE_TO_VERIFY_LEAF_SIGNATURE"])

/** The system code of a failure or of what caused it: the client's `fetch` wraps the socket's error in `cause`. */
const systemCodeOf = (failure: unknown): string | null => {
    let current: unknown = failure
    for (let depth = 0; depth < 4 && isRecord(current); depth += 1) {
        if (typeof current.code === "string") return current.code
        current = current.cause
    }
    return null
}

const oneLine = (text: string): string => text.replace(/\s+/gu, " ").trim().slice(0, 500)

/** The `message` of the API's Status object, whether the client handed the body over parsed or as text. */
export const statusMessageOf = (body: unknown): string => {
    let parsed: unknown = body
    if (typeof body === "string") {
        try {
            parsed = JSON.parse(body)
        } catch {
            return oneLine(body)
        }
    }
    return isRecord(parsed) && typeof parsed.message === "string" ? oneLine(parsed.message) : ""
}

/** How one failure is described: the operation, and whether it touched a Secret (then neither the cause nor the API's words are kept). */
export interface FailureScope {
    readonly operation: string
    readonly sensitive: boolean
    readonly context: Readonly<Record<string, unknown>>
}

/**
 * Maps whatever an API call rejected with to a `KubernetesError`: an `ApiException` of `@kubernetes/client-node` by its HTTP status,
 * a network failure by its system code, a `KubernetesError` as it is. For a Secret operation (`sensitive`) the cause and the API's
 * words are dropped, since a refused patch may echo the body that carried a value.
 */
export const mapApiFailure = (cause: unknown, scope: FailureScope): KubernetesError => {
    if (cause instanceof KubernetesError) return cause
    const context = { operation: scope.operation, ...scope.context }
    const kept = (init: KubernetesErrorInit): KubernetesErrorInit => (scope.sensitive ? { ...init, detail: "", context } : { ...init, cause, context })
    if (isRecord(cause) && typeof cause.code === "number") {
        return new KubernetesError(codeOfStatus(cause.code), kept({ status: cause.code, detail: statusMessageOf(cause.body) }))
    }
    const code = systemCodeOf(cause)
    if (code !== null && TIMEOUT_CODES.has(code)) return new KubernetesError(KUBERNETES_ERROR_CODES.Timeout, kept({ detail: code }))
    if (code !== null && NETWORK_CODES.has(code)) return new KubernetesError(KUBERNETES_ERROR_CODES.Unavailable, kept({ detail: code }))
    return new KubernetesError(KUBERNETES_ERROR_CODES.Unknown, kept({}))
}
