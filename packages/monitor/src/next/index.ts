import { createStackParser } from "@sentry/core"
import { nodeStackLineParser } from "@sentry/core/server"
import type { BrowserMonitorConfig } from "../browser/config.ts"
import { createCapture } from "../errors/capture.ts"
import type { Capture } from "../errors/capture.ts"
import { processFile } from "../errors/files.ts"
import { correlationIdOf, nameOf } from "../errors/scrub.ts"
import type { MonitorSeams } from "../ports.ts"

/** What the server of a Next app is watched with. */
export type NextMonitorConfig = Omit<BrowserMonitorConfig, "vitals">

/** What Next says of the request that failed; only the header with the id of the request is read. */
export interface FailedRequest {
    readonly headers: Readonly<Record<string, string | readonly string[] | undefined>>
}

/** Where in the app it failed. */
export interface FailedRoute {
    /** The template of the route, as `/orders/[id]`. */
    readonly routePath: string
}

const PER_MINUTE = 60
const PER_FAULT = 5

const SEAMS: MonitorSeams = { now: () => Date.now(), settled: () => undefined, warn: () => undefined, quietly: (work) => work() }

interface NextContext {
    readonly route: string
    readonly correlationId: string | undefined
}

let running: Capture<NextContext> | undefined

/** How Next itself says "go elsewhere" and "not found"; the digest of a real error is a number. */
const isSignal = (cause: unknown): boolean => {
    const digest: unknown = typeof cause === "object" && cause !== null ? Reflect.get(cause, "digest") : undefined
    return typeof digest === "string" && digest.startsWith("NEXT_")
}

/** Watches the server of a Next app. It is what `register` of `instrumentation.ts` calls. */
export const startNextMonitor = (config: NextMonitorConfig): void => {
    running = createCapture<NextContext>({
        dsn: config.dsn,
        origin: {
            platform: "node",
            release: `${config.app}@${config.version}`,
            environment: config.env,
            parser: createStackParser(nodeStackLineParser()),
            file: processFile(typeof process.cwd === "function" ? process.cwd() : "/"),
        },
        perMinute: PER_MINUTE,
        perFault: PER_FAULT,
        fetch: (input, init) => fetch(input, init),
        refused: isSignal,
        details: ({ route, correlationId }) => ({
            tags: { commit: config.commit, source: "next", web: nameOf(config.web), route: nameOf(route), correlation_id: correlationIdOf(correlationId) },
            transaction: nameOf(route),
        }),
    }, SEAMS)
}

/** Sends an error of a page, a route or an action on the server: the `onRequestError` of `instrumentation.ts`. */
export const reportRequestError = (cause: unknown, request: FailedRequest, route: FailedRoute): void => {
    const id = request.headers["x-request-id"]
    running?.capture(cause, { route: route.routePath, correlationId: typeof id === "string" ? id : undefined })
}
