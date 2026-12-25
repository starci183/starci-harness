import { subscribe, unsubscribe } from "node:diagnostics_channel"
import type { IncomingMessage, Server, ServerResponse } from "node:http"
import type { QuietLog } from "../host.ts"
import { CATALOG } from "../metrics/catalog.ts"
import type { MetricsRegistry } from "../metrics/registry.ts"
import type { OpenSpan, Tracer } from "../ports.ts"
import { enterScope } from "../scope.ts"
import { parentOf } from "../traces/parent.ts"

/** What the seams share. */
export interface SeamParts {
    readonly registry: MetricsRegistry
    readonly tracer: Tracer
    readonly log: QuietLog
    /** Milliseconds that only go forward. */
    readonly elapsed: () => number
}

/** What Node announces when a request arrives. */
interface RequestStarted {
    readonly request: IncomingMessage
    readonly response: ServerResponse
    readonly server: Server
}

const CHANNEL = "http.server.request.start"

/** Paths a middleware answers, so that no route of the router names them. */
const MOUNTS: ReadonlySet<string> = new Set(["/graphql"])

const UNMATCHED = "unmatched"

const pathOf = (request: IncomingMessage): string => (Reflect.get(request, "originalUrl") as string | undefined ?? request.url ?? "").split("?", 1)[0] ?? ""

/** The template of the route that answered, as the controller declares it; never the path that was asked. */
export const routeOf = (request: IncomingMessage): string => {
    const route: unknown = Reflect.get(request, "route")
    const path: unknown = typeof route === "object" && route !== null ? Reflect.get(route, "path") : undefined
    if (typeof path === "string") {
        const base: unknown = Reflect.get(request, "baseUrl")
        const joined = `${typeof base === "string" ? base : ""}${path}`
        return joined === "" ? "/" : joined
    }
    const asked = pathOf(request)
    return MOUNTS.has(asked) ? asked : UNMATCHED
}

const isStream = (response: ServerResponse): boolean => String(response.getHeader("content-type") ?? "").startsWith("text/event-stream")

const isStarted = (message: unknown): message is RequestStarted =>
    typeof message === "object" && message !== null && "request" in message && "response" in message && "server" in message

/** Gives a request nobody traced the id of its own trace, which the app's correlation middleware then takes as its id: one id leads to the log and to the trace. */
const announce = (request: IncomingMessage, span: OpenSpan): void => {
    if (span.traceparent !== "" && request.headers.traceparent === undefined && request.headers["x-request-id"] === undefined) request.headers.traceparent = span.traceparent
}

const incoming = (request: IncomingMessage): string | undefined => {
    const { traceparent } = request.headers
    if (typeof traceparent === "string") return traceparent
    const id = request.headers["x-request-id"]
    return typeof id === "string" ? parentOf(id) : undefined
}

/** Measures every request one server of the app answers, by what Node announces of it: nothing is patched and no middleware is needed. Answers what stops it. */
export const watchHttpServer = (server: Server, { registry, tracer, log, elapsed }: SeamParts): (() => void) => {
    const listen = (message: unknown): void => {
        if (!isStarted(message) || message.server !== server) return
        const { request, response } = message
        log.guard("http-server", () => {
            const started = elapsed()
            const method = request.method ?? ""
            const parent = incoming(request)
            const span = tracer.start({ name: method, kind: "server", ...(parent === undefined ? {} : { parent }) })
            announce(request, span)
            tracer.enter(span)
            enterScope({ pair: { request, response }, tracer })
            registry.move(CATALOG.httpActive.definition.name, { method }, 1)
            response.once("close", () => {
                log.guard("http-server", () => {
                    registry.move(CATALOG.httpActive.definition.name, { method }, -1)
                    const route = routeOf(request)
                    const status = response.headersSent ? response.statusCode : 0
                    // a stream of events lasts as long as the reader stays, which says nothing of how fast it was answered
                    if (!isStream(response)) registry.observe(CATALOG.httpDuration.definition.name, { method, route, status_code: String(status) }, (elapsed() - started) / 1000)
                    span.rename(`${method} ${route}`)
                    span.set("http.response.status_code", status)
                    span.end(status >= 500)
                })
            })
        })
    }
    subscribe(CHANNEL, listen)
    return () => { unsubscribe(CHANNEL, listen) }
}
