import { defaultStackParser } from "@sentry/browser"
import { getFilenameToDebugIdMap } from "@sentry/core"
import { createCapture } from "../errors/capture.ts"
import { pageFile } from "../errors/files.ts"
import { correlationIdOf, nameOf } from "../errors/scrub.ts"
import type { MonitorSeams } from "../ports.ts"
import type { BrowserMonitorConfig, BrowserReport } from "./config.ts"
import { pageOf } from "./pages.ts"

const PER_MINUTE = 20
const PER_FAULT = 3

/** The keepalive of a request counts against 64 KB of the page; an event is far below it. */
const REQUEST: RequestInit = { keepalive: true }

const SEAMS: MonitorSeams = { now: () => Date.now(), settled: () => undefined, warn: () => undefined, quietly: (work) => work() }

const textOf = (cause: unknown, name: string): string => {
    const value: unknown = typeof cause === "object" && cause !== null ? Reflect.get(cause, name) : undefined
    return typeof value === "string" ? value : ""
}

/** An HTTP answer of the 4xx family, as a GraphQL link throws it; a 5xx stays a fault. */
const isClientRefusal = (cause: unknown): boolean => {
    if (textOf(cause, "name") !== "ServerError") return false
    const status: unknown = typeof cause === "object" && cause !== null ? Reflect.get(cause, "statusCode") : undefined
    return typeof status === "number" && status >= 400 && status < 500
}

/** A refusal of the back end: its message is the back end's own sentence, so it leaves neither as a fault nor as the cause of one. */
const isRefusal = (cause: unknown): boolean => textOf(cause, "name") === "CombinedGraphQLErrors" || isClientRefusal(cause)

/**
 * What is no fault of the page: an error the server rendered and told of itself (Next gives it a `digest`, a redirect and a 404 too), a request
 * the visitor walked away from, the notice of a browser about its own layout loop, a script an extension of the visitor brought, and a
 * refusal of the back end that nobody caught (a GraphQL error, a 4xx): it carries the back end's own sentence, and the back end tells its faults itself.
 */
const isNoFault = (cause: unknown): boolean =>
    textOf(cause, "digest") !== ""
    || textOf(cause, "name") === "AbortError"
    || isRefusal(cause)
    || textOf(cause, "message").startsWith("ResizeObserver loop")
    || /^[^\n]*\n\s*(?:at .*)?[a-z-]+-extension:\/\//u.test(textOf(cause, "stack"))

/** Sends one fault of the page. */
export type BrowserCapture = (cause: unknown, report: Partial<BrowserReport>, path: string) => void

/** The sender of a page, loaded only where there is a tracker. */
export const createBrowserCapture = (config: BrowserMonitorConfig): BrowserCapture => {
    const faults = createCapture<Partial<BrowserReport> & { readonly path: string }>({
        dsn: config.dsn,
        origin: {
            platform: "javascript",
            release: `${config.app}@${config.version}`,
            environment: config.env,
            parser: defaultStackParser,
            file: pageFile,
            debugIds: () => getFilenameToDebugIdMap(defaultStackParser),
            omit: isRefusal,
        },
        perMinute: PER_MINUTE,
        perFault: PER_FAULT,
        fetch: (input, init) => fetch(input, init),
        request: REQUEST,
        refused: isNoFault,
        details: ({ path, event, correlationId }) => {
            const page = config.vitals === undefined ? undefined : pageOf(path, config.vitals.pages)
            return {
                tags: { commit: config.commit, source: "browser", web: nameOf(config.web), page, event: event === undefined ? undefined : nameOf(event), correlation_id: correlationIdOf(correlationId) },
                transaction: page,
            }
        },
    }, SEAMS)
    return (cause, report, path) => { faults.capture(cause, { ...report, path }) }
}
