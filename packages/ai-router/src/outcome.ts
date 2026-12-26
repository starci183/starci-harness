import type { ErrorClass, ProviderKind, RequestOutcome } from "./types.ts"

/** The system codes of a connection that was never opened: no request left. */
const NEVER_OPENED: ReadonlySet<string> = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"])

/** Statuses of the 4xx class that do not say whether the provider began: 424 blames another server, 499 is a request that was cancelled on its way. */
const UNDECIDED: ReadonlySet<number> = new Set([408, 409, 424, 425, 498, 499])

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

/** What is known of the vendor that answered. */
export interface Answerer {
    /** Absent for a vendor that is no provider of the router. */
    readonly kind?: ProviderKind
    /** True when the vendor does not bill a request it answers with this 5xx (`isUnbilledServerError`). */
    readonly unbilled: boolean
}

/** True for an error the provider wrote itself. A proxy before it answers a 502 or 503 in words of its own, also when the connection broke after the provider had taken the request. */
function isOwnError(body: unknown): boolean {
    const root: unknown = Array.isArray(body) ? body[0] : body
    // ElevenLabs has its errors under `detail`.
    return [fieldOf(root, "error"), fieldOf(root, "detail")].some((error) => typeof error === "string" ? error !== "" : typeof error === "object" && error !== null)
}

/**
 * What became of a request that was answered with an error status: not made when the provider refused it before it began, or
 * does not bill it (docs/design.md, a request is paid once, with the page of each provider). A 5xx speaks for the provider
 * only in the provider's own words, and not when its `x-should-retry` header is `false`: that one does not vouch for a
 * second request.
 */
export function outcomeOfStatus(status: number, answer: { readonly body: unknown; readonly shouldRetry: string | null }, from: Answerer): RequestOutcome {
    if (status >= 500) return (NO_ROOM.has(status) || from.unbilled) && answer.shouldRetry !== "false" && isOwnError(answer.body) ? "not_made" : "unknown"
    // Groq's own 498: its flex tier is at capacity and the request is not processed.
    if (status === 498 && from.kind === "groq") return "not_made"
    return status >= 400 && !UNDECIDED.has(status) ? "not_made" : "unknown"
}

/**
 * How a request that may be paid is sent. `fetch` follows a redirect unless it is told: it would send the request a second
 * time, and when the address it is sent on to is away, its error is that of a connection that was never opened, while the
 * provider had taken the request.
 */
export const SENT_ONCE = { method: "POST", redirect: "manual" } as const

/** What a redirect answer to such a request says; undefined for any other answer. Only the server is named, for the rest of the address may hold a secret. */
export function redirectMessage(response: Response): string | undefined {
    if (response.status < 300 || response.status >= 400) return undefined
    const location = response.headers.get("location") ?? ""
    const asked = URL.canParse(response.url) ? response.url : undefined
    const target = URL.canParse(location, asked) ? new URL(location, asked).origin : undefined
    const where = target === undefined ? "" : asked !== undefined && target === new URL(asked).origin ? ` to another path of ${target}` : ` to ${target}`
    return `a redirect${where}, which is not followed: set the base URL to the final address`
}

const REFUSALS: ReadonlySet<ErrorClass> = new Set<ErrorClass>(["rate_limit", "quota", "auth", "invalid_request", "model_not_found", "no_candidate", "config"])

/** What an error class says by itself, for an error nobody gave an outcome: a refusal was not made, anything else is not known. */
export function outcomeOfClass(errorClass: ErrorClass): RequestOutcome {
    return REFUSALS.has(errorClass) ? "not_made" : "unknown"
}
