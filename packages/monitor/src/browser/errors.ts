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

/**
 * What is no fault of the page: an error the server rendered and told of itself (Next gives it a `digest`, a redirect and a 404 too), a request
 * the visitor walked away from, the notice of a browser about its own layout loop, and a script an extension of the visitor brought.
 */
const isNoFault = (cause: unknown): boolean =>
    textOf(cause, "digest") !== ""
    || textOf(cause, "name") === "AbortError"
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
