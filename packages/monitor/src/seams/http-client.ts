import { AsyncLocalStorage } from "node:async_hooks"
import { subscribe, unsubscribe } from "node:diagnostics_channel"
import type { ClientRequest } from "node:http"
import { isQuiet } from "../host.ts"
import { CATALOG } from "../metrics/catalog.ts"
import type { CallOutcome } from "../metrics/catalog.ts"
import { OTHER } from "../metrics/definition.ts"
import type { OpenSpan } from "../ports.ts"
import type { SeamParts } from "./http-server.ts"

/** The names an app gives the hosts it calls. */
export type Peers = Readonly<Record<string, readonly string[]>>

/** A call that has begun and is not over. */
interface OpenCall {
    readonly started: number
    readonly peer: string
    readonly operation: string
    readonly span: OpenSpan
    /** The named call it was made in, which measures the whole. The answer arrives in the run of its connection, so it is kept from the start. */
    readonly within: NamedCall | undefined
}

/** What a named call learns from the requests made in it. */
interface NamedCall {
    status: number
}

const named = new AsyncLocalStorage<NamedCall>()

const outcomeOf = (status: number): CallOutcome => {
    if (status >= 500 || status === 0) return "failed"
    return status >= 400 ? "refused" : "ok"
}

const member = (value: unknown, key: string): unknown => (typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined)

const text = (value: unknown): string => (typeof value === "string" ? value : "")

const hostIn = (origin: string): string => {
    try {
        return new URL(origin).hostname
    } catch {
        return ""
    }
}

/** A host inside the network of the app. Only there does the trace go on: another company neither needs our ids nor is sent them. */
const isOurs = (host: string): boolean => host !== "" && (!host.includes(".") || /\.(?:internal|local|localhost|svc)$/u.test(host) || host.startsWith("127."))

/** Measures the calls this process makes to others, by what `fetch` and `node:http` announce of them. */
export class OutboundCalls {
    readonly #parts: SeamParts
    readonly #peerOf: ReadonlyMap<string, string>
    readonly #own: ReadonlySet<string>
    readonly #open = new WeakMap<object, OpenCall>()

    /** `own` are the hosts the package itself sends to: they are not watched. */
    constructor(parts: SeamParts, peers: Peers, own: readonly string[]) {
        this.#parts = parts
        this.#peerOf = new Map(Object.entries(peers).flatMap(([peer, hosts]) => hosts.map((host) => [host.toLowerCase(), peer] as const)))
        this.#own = new Set(own)
    }

    /** Listens; answers what stops it. */
    watch(): () => void {
        const channels: readonly (readonly [string, (message: unknown) => void])[] = [
            ["undici:request:create", (message) => { this.#beginFetch(member(message, "request")) }],
            ["undici:request:headers", (message) => { this.#end(member(message, "request"), Number(member(member(message, "response"), "statusCode") ?? 0)) }],
            ["undici:request:error", (message) => { this.#end(member(message, "request"), 0) }],
            ["http.client.request.created", (message) => { this.#beginHttp(member(message, "request")) }],
            ["http.client.response.finish", (message) => { this.#end(member(message, "request"), Number(member(member(message, "response"), "statusCode") ?? 0)) }],
            ["http.client.request.error", (message) => { this.#end(member(message, "request"), 0) }],
        ]
        const guarded = channels.map(([channel, listen]) => [channel, (message: unknown) => { this.#parts.log.guard("http-client", () => { listen(message) }) }] as const)
        for (const [channel, listen] of guarded) subscribe(channel, listen)
        return () => { for (const [channel, listen] of guarded) unsubscribe(channel, listen) }
    }

    /** Runs a call under a name of the business; the requests made in it are not measured a second time. */
    async outbound<T>(peer: string, operation: string, work: () => Promise<T>, isRefusal: (cause: unknown) => boolean): Promise<T> {
        const { registry, tracer, log, elapsed } = this.#parts
        const started = elapsed()
        const call: NamedCall = { status: 0 }
        const span = tracer.start({ name: `${peer} ${operation}`, kind: "client", attributes: { "peer.service": peer } })
        const settle = (outcome: CallOutcome): void => {
            log.guard("outbound", () => {
                registry.observe(CATALOG.outboundDuration.definition.name, { peer, operation, outcome }, (elapsed() - started) / 1000)
                span.end(outcome === "failed")
            })
        }
        try {
            const answer = await named.run(call, () => tracer.run(span, work))
            settle("ok")
            return answer
        } catch (cause) {
            settle(isRefusal(cause) || outcomeOf(call.status) === "refused" ? "refused" : "failed")
            throw cause
        }
    }

    #beginFetch(request: unknown): void {
        if (typeof request !== "object" || request === null) return
        const host = hostIn(text(member(request, "origin")))
        const call = this.#begin(request, host, text(member(request, "method")))
        const addHeader = member(request, "addHeader")
        if (call !== undefined && isOurs(host) && call.span.traceparent !== "" && typeof addHeader === "function") Reflect.apply(addHeader, request, ["traceparent", call.span.traceparent])
    }

    #beginHttp(request: unknown): void {
        if (typeof request !== "object" || request === null) return
        const { host, method, headersSent } = request as ClientRequest
        const call = this.#begin(request, host, method)
        if (call !== undefined && isOurs(host) && call.span.traceparent !== "" && !headersSent) (request as ClientRequest).setHeader("traceparent", call.span.traceparent)
    }

    #begin(request: object, host: string, method: string): OpenCall | undefined {
        if (isQuiet() || this.#own.has(host)) return undefined
        const { tracer, elapsed } = this.#parts
        const peer = this.#peerOf.get(host.toLowerCase()) ?? OTHER
        const operation = method.toLowerCase()
        const call = { started: elapsed(), peer, operation, span: tracer.start({ name: `${peer} ${operation}`, kind: "client", attributes: { "peer.service": peer } }), within: named.getStore() }
        this.#open.set(request, call)
        return call
    }

    #end(request: unknown, status: number): void {
        if (typeof request !== "object" || request === null) return
        const call = this.#open.get(request)
        if (call === undefined) return
        this.#open.delete(request)
        const outcome = outcomeOf(status)
        if (call.within !== undefined) call.within.status = status
        const { registry, elapsed } = this.#parts
        if (call.within === undefined) registry.observe(CATALOG.outboundDuration.definition.name, { peer: call.peer, operation: call.operation, outcome }, (elapsed() - call.started) / 1000)
        call.span.set("http.response.status_code", status)
        call.span.end(outcome === "failed")
    }
}
