import { DomainError } from "@starci/common"
import type { ErrorKind } from "@starci/common"

/** The wire codes of the Swarm package; the app maps each to its own error family (BE-ERROR) at the glue. */
export const SWARM_ERROR_CODES = {
    /** The module was registered with `connection: { kind: "off" }`: every call refuses. */
    Off: "SWARM_OFF",
    /** The Engine could not be reached: the socket, the pipe or the TCP address refused or dropped the connection, or TLS failed. */
    Unavailable: "SWARM_UNAVAILABLE",
    /** A call to the Engine ran past its time. */
    Timeout: "SWARM_TIMEOUT",
    /** `wait` ran past its `timeoutMs`; the job keeps running. */
    WaitTimeout: "SWARM_WAIT_TIMEOUT",
    /** The Engine answered 503: the node is not part of a swarm, or it is not a manager. */
    NotManager: "SWARM_NOT_MANAGER",
    /** The Engine or a socket proxy in front of it answered 403. */
    Forbidden: "SWARM_FORBIDDEN",
    /** The service, secret or secret target does not exist. */
    NotFound: "SWARM_NOT_FOUND",
    /** A name is taken, or a secret is still in use by a service. */
    Conflict: "SWARM_CONFLICT",
    /** A service update was refused because the service changed since it was read; retried, then reported. */
    VersionConflict: "SWARM_VERSION_CONFLICT",
    /** The package refused a spec, name or option before calling the Engine. */
    SpecInvalid: "SWARM_SPEC_INVALID",
    /** The Engine answered 400: it refused a request the package let through (a missing network, an image it cannot pin). */
    Rejected: "SWARM_REJECTED",
    /** The Engine answered 500 or another unexpected status, or a body the package could not read. */
    Unknown: "SWARM_UNKNOWN",
    /** A watch handler threw or rejected; the watch goes on and reports it to `onError` with the handler's error as the cause. */
    HandlerFailed: "SWARM_HANDLER_FAILED",
} as const

/** A wire code of the Swarm package. */
export type SwarmErrorCode = (typeof SWARM_ERROR_CODES)[keyof typeof SWARM_ERROR_CODES]

/** How a code travels, in the vocabulary of the harness back end's `ErrorKind`. */
export type SwarmErrorKind = Extract<ErrorKind, "invalid" | "forbidden" | "not-found" | "conflict" | "unavailable" | "internal">

/** The kind each code travels as. */
export const SWARM_ERROR_KINDS: Readonly<Record<SwarmErrorCode, SwarmErrorKind>> = {
    SWARM_OFF: "unavailable",
    SWARM_UNAVAILABLE: "unavailable",
    SWARM_TIMEOUT: "unavailable",
    SWARM_WAIT_TIMEOUT: "unavailable",
    SWARM_NOT_MANAGER: "unavailable",
    SWARM_FORBIDDEN: "forbidden",
    SWARM_NOT_FOUND: "not-found",
    SWARM_CONFLICT: "conflict",
    SWARM_VERSION_CONFLICT: "conflict",
    SWARM_SPEC_INVALID: "invalid",
    SWARM_REJECTED: "invalid",
    SWARM_UNKNOWN: "internal",
    SWARM_HANDLER_FAILED: "internal",
}

/** Non-secret context of an error: an operation, a name, a status, a limit. Never a secret value, an environment value or a request body. */
export type SwarmErrorContext = Readonly<Record<string, string | number | boolean | null>>

/** What a `SwarmError` is built from beside its code. */
export interface SwarmErrorInit {
    readonly cause?: unknown
    readonly context?: SwarmErrorContext
}

/** The one error class of the Swarm package, a `DomainError` of `@starci/common`: a wire code, the kind it travels as and non-secret context. */
export class SwarmError extends DomainError<SwarmErrorCode> {
    readonly kind: SwarmErrorKind
    /** Non-secret context; the package never puts a secret value, an environment value or a request body here. */
    readonly context: SwarmErrorContext

    constructor(code: SwarmErrorCode, init: SwarmErrorInit = {}) {
        super(init.cause === undefined ? { code } : { code, cause: init.cause })
        this.kind = SWARM_ERROR_KINDS[code]
        this.context = init.context ?? {}
    }
}

/** True when `error` is a `SwarmError` with `code`. */
export const isSwarmError = (error: unknown, code?: SwarmErrorCode): error is SwarmError =>
    error instanceof SwarmError && (code === undefined || error.code === code)

/** A spec refusal: SPEC_INVALID naming the field and the rule it broke. */
export const invalid = (field: string, rule: string): SwarmError => new SwarmError(SWARM_ERROR_CODES.SpecInvalid, { context: { field, rule } })
