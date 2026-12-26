import type { ErrorClass, ProviderKind, RequestOutcome } from "./types.ts"

/** The system codes of a connection that was never opened: no request left. */
const NEVER_OPENED: ReadonlySet<string> = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"])

/** Statuses of the 4xx class that do not say whether the provider began. */
const UNDECIDED: ReadonlySet<number> = new Set([408, 409, 425, 498])

/** The statuses of the 5xx class by which a provider says that it has no room for the request. */
const NO_ROOM: ReadonlySet<number> = new Set([503, 529])

/** How deep the causes of an error are read. */
const MAX_DEPTH = 8

const fieldOf = (value: unknown, field: string): unknown => (typeof value === "object" && value !== null ? Reflect.get(value, field) : undefined)

function isNeverOpened(cause: unknown): boolean {
    // Node tries every address of a name and says what became of each.
    const attempts = fieldOf(cause, "errors")
    if (Array.isArray(attempts)) return attempts.length > 0 && attempts.every(isNeverOpened)
    const code = fieldOf(cause, "code")
    return fieldOf(cause, "syscall") === "connect" || (typeof code === "string" && NEVER_OPENED.has(code))
}

/** What became of a request that got no answer: not made only when its connection was never opened; a broken one says nothing of what the provider did. */
export function outcomeOfFailure(cause: unknown): RequestOutcome {
    let link = cause
    for (let depth = 0; depth < MAX_DEPTH && link !== undefined && link !== null; depth++) {
        if (isNeverOpened(link)) return "not_made"
        link = fieldOf(link, "cause")
    }
    return "unknown"
}

/**
 * What became of a request that was answered with an error status: not made when the provider refused it before it began
 * (docs/design.md, a request is paid once, with the page of each provider). `shouldRetry` is the answer's `x-should-retry`
 * header: a provider that has no room and says `false` does not vouch for a second request.
 */
export function outcomeOfStatus(kind: ProviderKind, status: number, shouldRetry: string | null): RequestOutcome {
    if (NO_ROOM.has(status)) return shouldRetry === "false" ? "unknown" : "not_made"
    // Groq's own 498: its flex tier is at capacity and the request is not processed.
    if (status === 498 && kind === "groq") return "not_made"
    return status >= 400 && status < 500 && !UNDECIDED.has(status) ? "not_made" : "unknown"
}

const REFUSALS: ReadonlySet<ErrorClass> = new Set<ErrorClass>(["rate_limit", "quota", "auth", "invalid_request", "model_not_found", "no_candidate", "config"])

/** What an error class says by itself, for an error nobody gave an outcome: a refusal was not made, anything else is not known. */
export function outcomeOfClass(errorClass: ErrorClass): RequestOutcome {
    return REFUSALS.has(errorClass) ? "not_made" : "unknown"
}
