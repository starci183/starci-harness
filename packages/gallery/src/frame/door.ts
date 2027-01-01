// Every request the front end makes is answered inside the frame from answers finished at build time. Nothing leaves the page.
import type { Job } from "./job.ts"

export interface Door {
    /** Requests still being answered. */
    pending: number
    /** Operations and paths nothing answers. */
    readonly unanswered: Set<string>
}

type Scope = Pick<typeof globalThis, "fetch" | "XMLHttpRequest" | "EventSource" | "WebSocket" | "location">

interface Asked {
    readonly operationName?: string
    readonly variables?: Readonly<Record<string, unknown>>
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const reply = (status: number, body: unknown): Response => new Response(JSON.stringify(body ?? null), { status, headers: { "content-type": "application/json" } })
const never = (): Promise<Response> => new Promise<Response>(() => undefined)

/** A stream that opens and says nothing until its reader gives up. */
function silent(signal: AbortSignal | null | undefined): Response {
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            signal?.addEventListener("abort", () => { controller.error(new DOMException("aborted", "AbortError")) })
        },
    })
    return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } })
}

/** A session for the sample's person, unsigned: nothing outside the frame reads it. */
function grant(user: Job["user"]): unknown {
    const expires = Math.floor(Date.now() / 1000) + 86_400
    const part = (value: unknown): string => btoa(Array.from(new TextEncoder().encode(JSON.stringify(value)), (byte) => String.fromCharCode(byte)).join("")).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")
    return { accessToken: `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: user.id, email: user.email, name: user.name, exp: expires })}.x`, expiresIn: 86_400, expiresAt: new Date(expires * 1000).toISOString(), user }
}

/** A small XMLHttpRequest over `fetch`, so what axios asks takes the same door. */
function requestOver(scope: Scope): typeof XMLHttpRequest {
    class Request extends EventTarget {
        readyState = 0
        status = 0
        statusText = ""
        responseText = ""
        response: unknown = null
        responseType = ""
        responseURL = ""
        timeout = 0
        withCredentials = false
        readonly upload = new EventTarget()
        private method = "GET"
        private url = ""
        private headers: Record<string, string> = {}
        private isAborted = false
        open(method: string, url: string): void {
            this.method = method
            this.url = new URL(url, scope.location.href).href
            this.readyState = 1
        }
        setRequestHeader(name: string, value: string): void {
            this.headers[name] = value
        }
        getAllResponseHeaders(): string {
            return "content-type: application/json\r\n"
        }
        getResponseHeader(name: string): string | null {
            return name.toLowerCase() === "content-type" ? "application/json" : null
        }
        abort(): void {
            this.isAborted = true
        }
        send(body?: string | null): void {
            void scope.fetch(this.url, { method: this.method, headers: this.headers, body: body ?? null }).then(async (answer) => {
                if (this.isAborted) return
                this.status = answer.status
                this.responseURL = this.url
                this.responseText = await answer.text()
                this.response = this.responseType === "json" ? (JSON.parse(this.responseText || "null") as unknown) : this.responseType === "blob" ? new Blob([this.responseText]) : this.responseText
                this.readyState = 4
                for (const type of ["readystatechange", "load", "loadend"] as const) {
                    const event = new Event(type)
                    const handler = (this as unknown as Partial<Record<string, (event: Event) => void>>)[`on${type}`]
                    handler?.call(this, event)
                    this.dispatchEvent(event)
                }
            })
        }
    }
    return Request as unknown as typeof XMLHttpRequest
}

class SilentChannel extends EventTarget {
    readyState = 0
    readonly url: string
    constructor(url: string) {
        super()
        this.url = url
    }
    send(): void {
        // nothing leaves the frame
    }
    close(): void {
        this.readyState = 2
    }
}

/** Puts the door on a window. `defaults` are the answers of `answers.json`; `fileOf` is the address a public file of the app has in the site. */
export function install(scope: Scope, job: Job, defaults: Readonly<Record<string, unknown>>, fileOf: (address: string) => string = (address) => address): Door {
    const door: Door = { pending: 0, unanswered: new Set() }
    const real = scope.fetch.bind(scope)
    const answered = new Set<string>()
    const asked = new Map<string, number>()
    const keyOf = (variables: Asked["variables"], key: string): string => {
        const input = variables?.input
        const value = variables?.[key] ?? (isRecord(input) ? input[key] : undefined)
        if (typeof value === "string") return value
        return value === undefined ? "undefined" : JSON.stringify(value)
    }
    const directive = (given: unknown, request: Asked): unknown => {
        let at = given
        for (let step = 0; step < 8 && isRecord(at); step += 1) {
            if (typeof at.$after === "string") at = answered.has(at.$after) ? at.then : at.else
            else if (typeof at.$vary === "string") {
                const by = isRecord(at.by) ? at.by : {}
                const key = keyOf(request.variables, at.$vary)
                at = key in by ? by[key] : at.else
            } else if (Array.isArray(at.$sequence)) {
                const name = request.operationName ?? ""
                const count = asked.get(name) ?? 0
                asked.set(name, count + 1)
                at = (at.$sequence as unknown[])[Math.min(count, at.$sequence.length - 1)]
            } else break
        }
        return at
    }
    const answerOf = (key: string, request: Asked): unknown => {
        const own = directive(job.mock[key], request)
        return own === undefined || own === "empty" ? directive(defaults[key], request) : own
    }
    const graphql = (request: Asked): Promise<Response> => {
        const operation = request.operationName ?? "(unnamed)"
        const answer = answerOf(operation, request)
        if (answer === "hang") return never()
        if (answer === undefined || answer === "empty") {
            door.unanswered.add(operation)
            return Promise.resolve(reply(200, { errors: [{ message: `gallery: no answer for operation ${operation}` }] }))
        }
        answered.add(operation)
        return Promise.resolve(reply(200, answer))
    }
    // a key of a door that is not GraphQL: "/<path>" or "<METHOD> /<path>", the path a regular expression over the whole pathname; a key naming the method wins
    const keys = [...new Set([...Object.keys(job.mock), ...Object.keys(defaults)])].flatMap((key) => {
        const found = /^(?:([A-Z]+) )?(\/.*)$/u.exec(key)
        return found?.[2] === undefined ? [] : [{ key, method: found[1], path: new RegExp(`^(?:${found[2]})$`, "u") }]
    })
    const pathKey = (method: string, pathname: string): string | undefined => {
        const fit = keys.filter((one) => (one.method === undefined || one.method === method) && one.path.test(pathname))
        return (fit.find((one) => one.method !== undefined) ?? fit[0])?.key
    }
    const ofPath = (answer: unknown): Response => {
        if (!isRecord(answer) || typeof answer.$status !== "number") return reply(200, answer)
        const { $status: status, ...body } = answer
        return reply(status, body)
    }
    // the built files this frame itself needs; everything else the app asks stays in the frame
    const isOwn = (url: URL): boolean => url.origin === scope.location.origin && job.assets.some((prefix) => url.pathname === prefix || url.pathname.startsWith(`${prefix}/`))
    scope.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const request = input instanceof Request ? input : null
        const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url, scope.location.href)
        if (url.pathname.endsWith("/graphql")) {
            const raw = typeof init?.body === "string" ? init.body : ((await request?.clone().text()) ?? "{}")
            door.pending += 1
            try {
                return await graphql(JSON.parse(raw) as Asked)
            } finally {
                door.pending -= 1
            }
        }
        const method = (init?.method ?? request?.method ?? "GET").toUpperCase()
        const key = pathKey(method, url.pathname)
        if (key !== undefined) {
            const answer = answerOf(key, { operationName: key })
            if (answer === "hang") return never()
            answered.add(key)
            return ofPath(answer)
        }
        const rest = job.rest.find((one) => new RegExp(one.match, "u").test(url.href))
        if (rest !== undefined) return reply(rest.status ?? 200, rest.json)
        if (/\/auth\/(?:session|refresh)$/u.test(url.pathname)) return job.guest ? reply(401, {}) : reply(200, grant(job.user))
        if (new Headers(init?.headers ?? request?.headers).get("accept")?.includes("text/event-stream") === true) return silent(init?.signal ?? request?.signal)
        const file = new URL(fileOf(url.href), scope.location.href)
        if (isOwn(file)) return file.href === url.href ? real(input, init) : real(file, init)
        door.unanswered.add(`${method} ${url.pathname}`)
        return reply(404, {})
    }
    scope.XMLHttpRequest = requestOver(scope)
    scope.EventSource = SilentChannel as unknown as typeof EventSource
    scope.WebSocket = SilentChannel as unknown as typeof WebSocket
    return door
}
