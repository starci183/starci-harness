import { useEffect, useState } from "react"

/**
 * Why a read gave nothing, in the words the Grammar's `EmptyNotice reason` and `ErrorData.reason` take:
 *
 * - `offline`: no request leaves this device, or the site itself cannot be reached;
 * - `failed`: the network works and the API did not answer, or answered with a failure;
 * - `forbidden`: the API answered that this caller may not see it;
 * - `missing`: the API answered that the record does not exist.
 */
export type ReadFailure = "failed" | "offline" | "forbidden" | "missing"

/** What a failure says about itself. `silent` when nothing in it came from the API: the request may never have arrived. */
type Answer = "forbidden" | "missing" | "answered" | "silent"

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null

const STATUS_FIELDS = ["status", "statusCode"] as const

/** The HTTP status a failure carries: its own (`Response`, Apollo's `ServerError`) or that of its `response` (axios, ky). */
const statusOf = (error: Record<string, unknown>): number | undefined => {
    for (const holder of [error, error.response]) {
        if (!isRecord(holder)) continue
        for (const field of STATUS_FIELDS) {
            const status = holder[field]
            if (typeof status === "number" && status > 0) return status
        }
    }
    return undefined
}

/** `unavailable` is also what a front end's transport calls a request that got no answer, so it proves nothing. */
const answerOfKind = (kind: unknown): Answer | undefined => {
    if (typeof kind !== "string" || kind === "unavailable") return undefined
    return kind === "forbidden" ? "forbidden" : kind === "not-found" ? "missing" : "answered"
}

const answerOfStatus = (status: number): Answer => (status === 403 ? "forbidden" : status === 404 || status === 410 ? "missing" : "answered")

/** The GraphQL errors of an Apollo or plain GraphQL failure: each travels with the back end's `extensions.kind`. */
const answerOfGraphQL = (errors: unknown): Answer | undefined => {
    if (!Array.isArray(errors) || errors.length === 0) return undefined
    const answers = errors.map((entry) => (isRecord(entry) && isRecord(entry.extensions) ? answerOfKind(entry.extensions.kind) : undefined))
    return answers.find((answer) => answer === "forbidden") ?? answers.find((answer) => answer === "missing") ?? "answered"
}

/** How deep a chain of `cause` is followed. */
const MAX_CAUSES = 5

const answerOf = (error: unknown): Answer => {
    let current = error
    for (let depth = 0; depth < MAX_CAUSES && isRecord(current); depth += 1) {
        const status = statusOf(current)
        const answer = answerOfKind(current.kind) ?? answerOfGraphQL(current.errors) ?? (status === undefined ? undefined : answerOfStatus(status))
        if (answer !== undefined) return answer
        current = current.cause
    }
    return "silent"
}

const isBrowserOffline = (): boolean => typeof navigator !== "undefined" && !navigator.onLine

/**
 * Reads a failure at once, with no request. An answer from the API always wins over the browser's word. With no answer it is `offline` only
 * while the browser says so: `navigator.onLine` is right when it says "offline" and proves nothing when it says "online" (a Wi-Fi with no
 * internet is online), which is what `useReadFailure` asks further.
 */
export const readFailureOf = (error: unknown, isOffline: boolean = isBrowserOffline()): ReadFailure => {
    const answer = answerOf(error)
    if (answer === "forbidden" || answer === "missing") return answer
    return answer === "silent" && isOffline ? "offline" : "failed"
}

/** What a probe needs besides its address; both are injected in specs. */
export interface ReachSiteOptions {
    /** How long the site has to answer, 3000 by default. */
    readonly timeoutMs?: number
    readonly fetch?: (url: string, init: RequestInit) => Promise<unknown>
}

/** Where a probe asks by default: a small file of the site itself, on the page's own origin. */
export const PROBE_URL = "/favicon.ico"

/** How long a probe waits for the site. */
export const PROBE_TIMEOUT_MS = 3000

/** Whether the site answers at all: any response counts, a 404 included. It never rejects. */
export const canReachSite = async (url: string = PROBE_URL, options: ReachSiteOptions = {}): Promise<boolean> => {
    const send = options.fetch ?? ((input: string, init: RequestInit) => fetch(input, init))
    try {
        await send(url, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(options.timeoutMs ?? PROBE_TIMEOUT_MS) })
        return true
    } catch {
        return false
    }
}

/**
 * The failure of a read for its notice, or `undefined` with no error. It answers at once with `readFailureOf`; when the API gave no answer
 * though the browser says it is online, it asks the site once: the site does not answer either, so it is the network (`offline`), not the API.
 * The site must be served from another process than the API, or both fall silent together. Hold `error` steady between renders (SWR does).
 */
export const useReadFailure = (error: unknown, probe: () => Promise<boolean> = canReachSite): ReadFailure | undefined => {
    const [unreachable, setUnreachable] = useState<unknown>(undefined)
    const hasError = error !== undefined && error !== null
    const isUnsure = hasError && answerOf(error) === "silent" && !isBrowserOffline()
    useEffect(() => {
        if (!isUnsure) return undefined
        let isCurrent = true
        void probe().then((isReachable) => {
            if (isCurrent) setUnreachable(isReachable ? undefined : error)
        })
        return () => {
            isCurrent = false
        }
    }, [error, isUnsure, probe])
    if (!hasError) return undefined
    return isUnsure && unreachable === error ? "offline" : readFailureOf(error)
}
