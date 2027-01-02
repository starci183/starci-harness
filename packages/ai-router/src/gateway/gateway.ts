import { isPlainRecord } from "@starci/common"
import { createHash, randomUUID, timingSafeEqual } from "node:crypto"
import { createServer } from "node:http"
import type { IncomingMessage, Server, ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { AiRouterError } from "../errors.ts"
import type { AiRouter, AnthropicMessagesRequest, AnthropicStreamEvent, CallOptions, CatalogModel, ChatCompletionChunk, ChatCompletionRequest, EmbeddingsRequest, ErrorClass, MaybePromise, ModelPolicy, RequestOutcome, RouterCatalog, Usage } from "../types.ts"
import { dayOf, KeyAdmin, KeyAdminError } from "./keys.ts"
import type { KeySpec, KeyStore, MountedKeySpec, StoredKey } from "./keys.ts"

/** How a gateway is built over a router. */
export interface GatewayOptions {
    /** Where virtual keys and their usage live. */
    readonly keys: KeyStore
    /**
     * Keys mounted from secrets the app already holds, so a deploy needs no `keys create`. Each secret is read once
     * here, checked to start with `sk-starci-<label>-`, and kept only as its SHA-256; the key is never written to
     * the store, has the stable id `key_<16 hex>` of its label (its quota and usage survive a new secret), lists with
     * `mounted: true`, and refuses revoke, rotate and update. An invalid key or a label given twice throws a
     * `MountedKeyError` here; a secret or id a stored key holds rejects `ready()`.
     */
    readonly mountedKeys?: readonly MountedKeySpec[]
    /** Returns the admin token at each admin request; absent, or an empty answer, turns the admin API off. */
    readonly adminToken?: () => MaybePromise<string | undefined>
    /** The largest request body read, in bytes. Default 4 MiB. */
    readonly maxBodyBytes?: number
    /** The clock of quotas and usage days. Default `Date.now`. */
    readonly clock?: () => number
    /** Receives a failure no response can carry any more (a usage write after the reply was sent). */
    readonly onError?: (error: unknown) => void
}

/** An OpenAI-compatible HTTP front over one router, with virtual keys, quotas, usage and an admin API. */
export interface AiRouterGateway {
    /** The key administration the admin API and the CLI share. */
    readonly admin: KeyAdmin
    /**
     * Resolves once the mounted keys are checked against the store, and rejects with a `MountedKeyError` when a stored
     * key holds a mounted key's secret or id. `listen`, `handle` and the Nest module wait for it.
     */
    ready(): Promise<void>
    /** Answers one HTTP request; mount it on any Node HTTP server or framework (a body a framework parsed is used as is). */
    handle(request: IncomingMessage, response: ServerResponse): Promise<void>
    /** Listens on a port (0: any free port) and resolves to the bound address. */
    listen(port: number, host?: string): Promise<{ readonly port: number; readonly host: string; readonly url: string }>
    /** Stops listening, ends open connections and releases the router subscription; the key store stays open. */
    close(): Promise<void>
}

/** Who failed a call, as an error object says it: never the key. */
interface Failed {
    readonly provider?: string
    readonly model?: string
    /** The HTTP status the last attempt's provider answered. */
    readonly upstream_status?: number
    /** The router's class of the failure: it tells a timeout from a refusal where the status is the same. */
    readonly error_class?: ErrorClass
}

/** A refusal the gateway answers as an OpenAI error object. */
class GatewayError extends Error {
    readonly status: number
    readonly type: string
    readonly code: string
    readonly retryAfter: number | undefined
    /** Whether a provider may have done the request; absent: the gateway refused it before it asked one. */
    readonly requestOutcome: RequestOutcome | undefined
    /** Who failed, when the router knows. */
    readonly failed: Failed

    constructor(status: number, code: string, message: string, options: { type?: string; retryAfter?: number | undefined; requestOutcome?: RequestOutcome; failed?: Failed } = {}) {
        super(message)
        this.status = status
        this.code = code
        this.type = options.type ?? (status === 401 ? "authentication_error" : status === 403 ? "permission_error" : status === 429 ? "rate_limit_error" : status >= 500 ? "api_error" : "invalid_request_error")
        this.retryAfter = options.retryAfter
        this.requestOutcome = options.requestOutcome
        this.failed = options.failed ?? {}
    }

    /** The outcome a usage row records for this refusal. */
    get outcome(): string {
        return `rejected:${this.code}`
    }
}

const DEFAULT_MAX_BODY = 4 * 1024 * 1024
const MINUTE = 60_000

/** What became of the request, as the error object says it. */
const outcomeField = ({ requestOutcome }: GatewayError): { outcome?: RequestOutcome } => (requestOutcome === undefined ? {} : { outcome: requestOutcome })

function errorBody(error: GatewayError): { error: { message: string; type: string; param: null; code: string; outcome?: RequestOutcome } & Failed } {
    return { error: { message: error.message, type: error.type, param: null, code: error.code, ...outcomeField(error), ...error.failed } }
}

/** The headers of an error answer. The SDKs of OpenAI and Anthropic ask again after a 5xx by themselves unless `x-should-retry` is `false`: after a request that may have been done they must not. */
function errorHeaders(error: GatewayError, headers: Readonly<Record<string, string>>): Record<string, string> {
    return {
        ...headers,
        ...(error.retryAfter === undefined ? {} : { "retry-after": String(error.retryAfter) }),
        ...(error.requestOutcome === "unknown" ? { "x-should-retry": "false" } : {}),
    }
}

function send(response: ServerResponse, status: number, body: unknown, headers: Readonly<Record<string, string>> = {}): void {
    const text = JSON.stringify(body)
    response.writeHead(status, { "content-type": "application/json", "content-length": String(Buffer.byteLength(text)), ...headers })
    response.end(text)
}

function sendError(response: ServerResponse, error: GatewayError, headers: Readonly<Record<string, string>> = {}): void {
    send(response, error.status, errorBody(error), errorHeaders(error, headers))
}

function secondsUntil(at: number, now: number): number {
    return Math.max(1, Math.ceil((at - now) / 1000))
}

/** The Retry-After of a pool whose keys are all blacklisted: until the earliest returns, else this many seconds. */
export const BLACKLISTED_RETRY_AFTER_S = 300

function retryAfterOf(error: AiRouterError, now: number): number {
    return error.retryAt === undefined ? BLACKLISTED_RETRY_AFTER_S : secondsUntil(error.retryAt, now)
}

function failedOf(error: AiRouterError): Failed {
    const status = error.attempts.at(-1)?.status
    return {
        ...(error.provider === undefined ? {} : { provider: error.provider }),
        ...(error.model === undefined ? {} : { model: error.model }),
        ...(status === undefined ? {} : { upstream_status: status }),
        error_class: error.errorClass,
    }
}

/** A router failure as the gateway answers it: its status, whether a provider may have done the request, and who failed. */
function fromRouterError(error: unknown, now: number): GatewayError {
    const { status, code, message, type, retryAfter } = statusError(error, now)
    const known = error instanceof AiRouterError
    return new GatewayError(status, code, message, { type, retryAfter, requestOutcome: known ? error.outcome : "unknown", failed: known ? failedOf(error) : {} })
}

/** Maps a router failure to the status a client can act on; the message is the router's, which never holds a key value. */
function statusError(error: unknown, now: number): GatewayError {
    if (!(error instanceof AiRouterError)) return new GatewayError(502, "upstream_error", "the pool failed to answer")
    const retry = error.retryAt === undefined ? {} : { retryAfter: secondsUntil(error.retryAt, now) }
    switch (error.errorClass) {
        case "invalid_request": {
            const status = error.status !== undefined && error.status >= 400 && error.status < 500 && error.status !== 401 && error.status !== 403 && error.status !== 429 ? error.status : 400
            return new GatewayError(status, "upstream_invalid_request", error.message)
        }
        case "model_not_found":
            // A self-hosted server does not hold the model (not pulled): a 404 the caller fixes by pulling it, never retried.
            return new GatewayError(404, "model_not_found", error.message)
        case "config":
            return new GatewayError(400, "invalid_request", error.message)
        case "no_candidate":
            return new GatewayError(503, "pool_unavailable", `no model of the pool can serve this request: ${error.message}`, retry)
        case "rate_limit":
            return new GatewayError(503, "pool_rate_limited", `every key of the pool is rate limited: ${error.message}`, retry)
        case "quota":
            // Every key that could serve is blacklisted for a spent quota or budget: come back when the first one returns.
            return new GatewayError(503, "pool_quota_exhausted", `every upstream key for this request has exhausted its quota or credit: ${error.message}`, { retryAfter: retryAfterOf(error, now) })
        case "deadline":
            return new GatewayError(504, "pool_timeout", error.message)
        case "cancelled":
            return new GatewayError(499, "cancelled", error.message)
        case "auth":
            // Every key is refused or unset, until an operator seals a new secret: the client can only come back later.
            return new GatewayError(503, "pool_auth_failed", "no upstream key of the pool is accepted: each is blacklisted until its secret changes", { retryAfter: retryAfterOf(error, now) })
        case "transient":
        case "timeout":
        case "network":
        case "stream":
            return new GatewayError(502, "upstream_error", `the pool failed to answer: ${error.message}`, retry)
    }
}

function bearer(request: IncomingMessage): string | undefined {
    const header = request.headers.authorization
    if (header === undefined) return undefined
    const match = /^Bearer\s+(\S+)\s*$/i.exec(header)
    return match?.[1]
}

function sameSecret(given: string, expected: string): boolean {
    const a = createHash("sha256").update(given).digest()
    const b = createHash("sha256").update(expected).digest()
    return timingSafeEqual(a, b)
}

/** How much of a body past the limit is read, and dropped, so that a client still sending hears the 413 and no reset. */
const DISCARDED_BODY = 256 * 1024 * 1024

async function readBody(request: IncomingMessage, limit: number): Promise<unknown> {
    // A framework that parsed the body already (express.json, a Nest controller) leaves it on the request.
    const parsed = (request as IncomingMessage & { body?: unknown }).body
    if (parsed !== undefined) return typeof parsed === "string" || Buffer.isBuffer(parsed) ? parseJson(parsed.toString()) : parsed
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of request as AsyncIterable<Buffer>) {
        size += chunk.length
        if (size <= limit) chunks.push(chunk)
        else chunks.length = 0
        if (size > limit + DISCARDED_BODY) break
    }
    if (size > limit) throw new GatewayError(413, "request_too_large", `the request body is larger than ${String(limit)} bytes`)
    return parseJson(Buffer.concat(chunks).toString("utf8"))
}

function parseJson(text: string): unknown {
    try {
        return JSON.parse(text)
    } catch {
        throw new GatewayError(400, "invalid_json", "the request body is not JSON")
    }
}

function allows(list: readonly string[], name: string): boolean {
    return list.includes("*") || list.includes(name)
}

function modelNamed(catalog: RouterCatalog, name: string): CatalogModel | undefined {
    return catalog.models.find((model) => model.id === name || model.aliases.includes(name))
}

function modelAllowed(key: StoredKey, model: CatalogModel): boolean {
    return [model.id, ...model.aliases].some((name) => allows(key.models, name))
}

/** Writes and waits for the socket to take it, so a slow client holds the upstream stream back. */
function write(response: ServerResponse, text: string): Promise<void> {
    if (response.write(text)) return Promise.resolve()
    return new Promise((resolve) => {
        const done = (): void => {
            response.off("drain", done)
            response.off("close", done)
            resolve()
        }
        response.on("drain", done)
        response.on("close", done)
    })
}

/** What one routed call sends to the router, once the key's bindings are applied. */
interface Target {
    readonly options: CallOptions
    /** The request's `model` is dropped when it named a profile, so the profile decides. */
    readonly dropModel: boolean
}

/** One name of `GET /v1/models`: OpenAI's model object, plus how the gateway serves it. */
interface ListedModel {
    readonly id: string
    readonly object: "model"
    readonly created: number
    readonly owned_by: string
    /** The protocol of its first candidate: the client to speak to it with. Absent when nothing serves it. */
    readonly kind?: Kind
    /** Every protocol it is served through, in the order they are tried. */
    readonly kinds: readonly Kind[]
    readonly serves: readonly ("chat" | "embeddings")[]
    /** The vector length of an embeddings name, when its model declares one. */
    readonly dimensions?: number
}

/** An authenticated, admitted request on its way to the router. */
interface Prepared {
    readonly key: StoredKey
    readonly body: Record<string, unknown>
    readonly target: Target
    readonly started: number
    readonly requestId: string
}

interface Captured {
    usage?: Usage
    cost?: number
    served?: Served
}

/** Which lane answered, as a response says it: never the key. */
interface Served {
    readonly provider: string
    readonly model: string
    readonly attempts: number
    readonly cost?: number
}

/** A request id a client may name its call by: short, and nothing a header or a log line could be broken with. */
const REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/

/** The wire protocols a client may speak to the gateway, and a model may be served through. */
type Kind = "openai" | "anthropic"

/** The header by which a client keeps its call on the providers of one protocol. */
const KIND_HEADER = "x-ai-router-kind"

/**
 * One chunk of a stream in the one shape every client library adds up right, whatever the provider sent: no usage on a chunk of the answer (it goes
 * out once, in the chunk that closes the stream; a library that sums the chunks would count it again), and the role on the first piece of each choice
 * (`spoken` holds the choices that began).
 */
function plainChunk(chunk: ChatCompletionChunk, spoken: Set<number>): Record<string, unknown> {
    const rest: Record<string, unknown> = { ...chunk }
    delete rest.usage
    const choices = chunk.choices.map((choice) => {
        if (spoken.has(choice.index)) return choice
        spoken.add(choice.index)
        return { ...choice, delta: { role: "assistant", ...choice.delta } }
    })
    return { ...rest, choices }
}

/** A usage with the lane that answered inside it: the one place every client library hands on untouched. */
function withRouting(usage: unknown, served: Served | undefined): unknown {
    return isPlainRecord(usage) && served !== undefined ? { ...usage, served } : usage
}

/** A refusal in Anthropic's error shape, for a client that speaks the Messages API. */
function nativeErrorBody(error: GatewayError): { type: "error"; error: { type: string; message: string; code: string; outcome?: RequestOutcome } & Failed } {
    return { type: "error", error: { type: error.type, message: error.message, code: error.code, ...outcomeField(error), ...error.failed } }
}

function servedHeaders(served: Served): Record<string, string> {
    return { "x-ai-router-provider": served.provider, "x-ai-router-model": served.model, "x-ai-router-attempts": String(served.attempts), ...(served.cost === undefined ? {} : { "x-ai-router-cost": String(served.cost) }) }
}

/**
 * Creates the gateway over a router; nothing listens until `listen`. It reads the router's catalog at each request,
 * so over a live router (`createLiveRouter`) its model list, routing and key checks follow the pool.
 */
export function createGateway(router: AiRouter, options: GatewayOptions): AiRouterGateway {
    const clock = options.clock ?? Date.now
    const live = "replace" in router && typeof router.replace === "function"
    const admin = new KeyAdmin(options.keys, { catalog: live ? () => router.catalog() : router.catalog(), clock, onError: report, ...(options.mountedKeys === undefined ? {} : { mounted: options.mountedKeys }) })
    const checked = admin.checkMounted()
    // A refusal surfaces through ready(), listen() and handle(); it must not also be an unhandled rejection.
    checked.catch(() => undefined)
    const maxBody = options.maxBodyBytes ?? DEFAULT_MAX_BODY
    const servers = new Set<Server>()
    // A stream's usage reaches the gateway through the attempt event of its request id.
    const captured = new Map<string, Captured>()
    const unsubscribe = router.on("attempt", (event) => {
        const slot = captured.get(event.requestId)
        if (slot === undefined || event.outcome !== "success") return
        if (event.usage !== undefined) slot.usage = event.usage
        if (event.cost !== undefined) slot.cost = event.cost
        slot.served = { provider: event.provider, model: event.model, attempts: event.attempt, ...(event.cost === undefined ? {} : { cost: event.cost }) }
    })
    const inflight = new Set<string>()

    /**
     * The id of one call: the client's own `x-request-id` when it sends a well-formed one no call in flight uses, so an
     * app in the router's process can match its call to the router's events; else a new one.
     */
    function requestIdOf(request: IncomingMessage): string {
        const named = request.headers["x-request-id"]
        return typeof named === "string" && REQUEST_ID.test(named) && !inflight.has(named) ? named : randomUUID()
    }

    function report(error: unknown): void {
        try {
            options.onError?.(error)
        } catch {
            // The observer's failure is the observer's.
        }
    }

    async function record(key: StoredKey, started: number, outcome: string, usage: Usage | undefined, cost: number | undefined): Promise<void> {
        try {
            await options.keys.record(key.id, dayOf(started), {
                outcome,
                promptTokens: usage?.prompt_tokens ?? 0,
                completionTokens: usage?.completion_tokens ?? 0,
                cost: cost ?? 0,
                latencyMs: clock() - started,
            })
        } catch (error) {
            report(error)
        }
    }

    async function authenticate(request: IncomingMessage): Promise<StoredKey> {
        // An Anthropic client sends its key as x-api-key; it is the same virtual key.
        const named = request.headers["x-api-key"]
        const secret = bearer(request) ?? (typeof named === "string" && named !== "" ? named : undefined)
        if (secret === undefined) throw new GatewayError(401, "missing_api_key", "send the key as Authorization: Bearer sk-starci-... (or as x-api-key)")
        const key = await admin.authenticate(secret)
        if (key === undefined) throw new GatewayError(401, "invalid_api_key", "the API key is not valid")
        if (key.revokedAt !== null) throw new GatewayError(401, "invalid_api_key", "the API key was revoked")
        if (!key.enabled) throw new GatewayError(401, "invalid_api_key", "the API key is disabled")
        return key
    }

    /** The providers that speak one protocol; a call narrowed to a kind is routed among them only. */
    function providersOf(catalog: RouterCatalog, kind: Kind): string[] {
        return catalog.providers.filter((provider) => provider.protocol === kind).map((provider) => provider.id)
    }

    /** Narrows a target to the providers of one protocol, refusing a name none of them serves. */
    function narrowed(catalog: RouterCatalog, routed: Target, name: string, served: readonly Kind[], kind: Kind | undefined): Target {
        if (kind === undefined) return routed
        if (!served.includes(kind)) {
            const route = served.includes("anthropic") ? "/v1/messages" : "/v1/chat/completions"
            throw new GatewayError(400, "model_not_supported", `"${name}" is not served through the ${kind} protocol: call it at ${route}`)
        }
        return { ...routed, options: { ...routed.options, policy: { ...routed.options.policy, providers: providersOf(catalog, kind) } } }
    }

    /** Refuses a mounted key whose names could not be read: it may call nothing, whatever it asks for. */
    function requireBindings(key: StoredKey): void {
        if (admin.bindingFailed(key)) throw new GatewayError(403, "model_not_allowed", "this key may call nothing now: its bindings could not be read")
    }

    function target(key: StoredKey, name: unknown, operation: "chat" | "embeddings", kind?: Kind): Target {
        requireBindings(key)
        if (typeof name !== "string" || name === "") throw new GatewayError(400, "missing_model", "model is required: a profile name or a model id")
        const pinned: ModelPolicy = key.allowFallback ? {} : { allowFallback: false }
        const needs = operation === "embeddings" ? "embeddings" : "chat"
        const catalog = router.catalog()
        const profile = catalog.profiles.find((entry) => entry.name === name)
        if (profile !== undefined) {
            if (!allows(key.profiles, name)) throw new GatewayError(403, "model_not_allowed", `this key may not call profile "${name}"`)
            if (profile.serves.length > 0 && !profile.serves.includes(needs)) throw new GatewayError(400, "model_not_supported", `the profile "${name}" does not serve ${operation}`)
            return narrowed(catalog, { options: { profile: name, ...(key.allowFallback ? {} : { policy: pinned }) }, dropModel: true }, name, profile.protocols, kind)
        }
        const model = modelNamed(catalog, name)
        if (model === undefined) {
            // A name the key is bound to is one a live pool has not got right now: its keys may return.
            if (live && (key.profiles.includes(name) || key.models.includes(name))) {
                throw new GatewayError(503, "pool_unavailable", `no model of the pool can serve this request: "${name}" is not in the pool now`, { requestOutcome: "not_made" })
            }
            throw new GatewayError(404, "model_not_found", `the model "${name}" does not exist`)
        }
        // A model the key's allowlist does not name is refused, never remapped to a profile.
        if (!modelAllowed(key, model)) throw new GatewayError(403, "model_not_allowed", `this key may not call model "${name}"`)
        if (!model.capabilities.includes(needs)) throw new GatewayError(400, "model_not_supported", `the model "${name}" does not serve ${operation}`)
        // An embeddings call never falls back: another model is another vector space.
        if (operation === "embeddings") return { options: { policy: { model: name, allowFallback: false } }, dropModel: false }
        // A direct call falls back only to the pool's default fallbacks this key may call itself.
        const fallbacks = catalog.defaults.fallbacks.filter((fallback) => {
            const entry = modelNamed(catalog, fallback)
            return entry !== undefined && entry.id !== model.id && modelAllowed(key, entry)
        })
        return narrowed(catalog, { options: { policy: { model: name, fallbacks, ...pinned } }, dropModel: false }, name, model.protocols, kind)
    }

    async function admit(key: StoredKey, now: number): Promise<void> {
        const quota = key.quota
        if (quota.tokensPerDay !== undefined || quota.costPerDay !== undefined || quota.costPerMonth !== undefined) {
            const today = dayOf(now)
            const rows = await options.keys.usage(key.id, `${today.slice(0, 8)}01`, today)
            const day = rows.find((row) => row.day === today)
            const date = new Date(now)
            const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1)
            if (quota.tokensPerDay !== undefined && (day?.promptTokens ?? 0) + (day?.completionTokens ?? 0) >= quota.tokensPerDay) {
                throw new GatewayError(429, "tokens_per_day_exceeded", `this key used its ${String(quota.tokensPerDay)} tokens for today (UTC)`, { retryAfter: secondsUntil(midnight, now) })
            }
            if (quota.costPerDay !== undefined && (day?.cost ?? 0) >= quota.costPerDay) {
                throw new GatewayError(429, "cost_per_day_exceeded", `this key spent its ${String(quota.costPerDay)} for today (UTC)`, { retryAfter: secondsUntil(midnight, now) })
            }
            const month = rows.reduce((sum, row) => sum + row.cost, 0)
            if (quota.costPerMonth !== undefined && month >= quota.costPerMonth) {
                const next = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)
                throw new GatewayError(429, "cost_per_month_exceeded", `this key spent its ${String(quota.costPerMonth)} for this month (UTC)`, { retryAfter: secondsUntil(next, now) })
            }
        }
        if (quota.requestsPerMinute !== undefined) {
            const minute = Math.floor(now / MINUTE)
            const count = await options.keys.hit(key.id, minute)
            if (count > quota.requestsPerMinute) {
                throw new GatewayError(429, "requests_per_minute_exceeded", `this key is limited to ${String(quota.requestsPerMinute)} requests a minute`, { retryAfter: secondsUntil((minute + 1) * MINUTE, now) })
            }
        }
    }

    /** Reads the body and applies the key's bindings and quotas; a refusal is recorded against the key. */
    async function prepare(key: StoredKey, request: IncomingMessage, operation: "chat" | "embeddings", native = false): Promise<Prepared> {
        const started = clock()
        try {
            const body = await readBody(request, maxBody)
            if (!isPlainRecord(body)) throw new GatewayError(400, "invalid_request", "the request body must be a JSON object")
            if (operation === "chat" && !Array.isArray(body.messages)) throw new GatewayError(400, "invalid_request", "messages is required")
            const asked = request.headers[KIND_HEADER]
            if (asked !== undefined && asked !== "openai" && asked !== "anthropic") throw new GatewayError(400, "invalid_request", `${KIND_HEADER} must be openai or anthropic`)
            // A Messages request is served by Anthropic providers only: nothing translates it for another protocol.
            const kind: Kind | undefined = native ? "anthropic" : operation === "chat" ? asked : undefined
            if (operation === "embeddings" && typeof body.input !== "string" && !Array.isArray(body.input)) throw new GatewayError(400, "invalid_request", "input is required")
            const resolved = target(key, body.model, operation, kind)
            await admit(key, started)
            return { key, body, target: resolved, started, requestId: requestIdOf(request) }
        } catch (error) {
            if (error instanceof GatewayError) await record(key, started, error.outcome, undefined, undefined)
            throw error
        }
    }

    function callBody(body: Record<string, unknown>, routed: Target): Record<string, unknown> {
        const out: Record<string, unknown> = { ...body }
        delete out.stream
        if (routed.dropModel) delete out.model
        return out
    }

    function controllerFor(response: ServerResponse): AbortController {
        const controller = new AbortController()
        response.on("close", () => {
            if (!response.writableFinished) controller.abort()
        })
        return controller
    }

    async function unary(response: ServerResponse, operation: "chat" | "embeddings", { key, body, target: routed, started, requestId }: Prepared): Promise<void> {
        const headers = { "x-request-id": requestId }
        const options: CallOptions = { ...routed.options, requestId, signal: controllerFor(response).signal, memoryScope: key.id }
        inflight.add(requestId)
        try {
            const result =
                operation === "chat" ? await router.chat(callBody(body, routed) as unknown as ChatCompletionRequest, options) : await router.embeddings(callBody(body, routed) as unknown as EmbeddingsRequest, options)
            const { routing, ...answer } = result
            const served: Served = { provider: routing.provider, model: routing.model, attempts: routing.attempts, ...(routing.cost === undefined ? {} : { cost: routing.cost }) }
            send(response, 200, { ...answer, ...(answer.usage === undefined ? {} : { usage: withRouting(answer.usage, served) }) }, { ...headers, ...servedHeaders(served) })
            await record(key, started, "success", result.usage, routing.cost)
        } catch (error) {
            const refusal = fromRouterError(error, clock())
            await record(key, started, `error:${error instanceof AiRouterError ? error.errorClass : "unknown"}`, undefined, undefined)
            sendError(response, refusal, headers)
        } finally {
            inflight.delete(requestId)
        }
    }

    async function stream(response: ServerResponse, { key, body, target: routed, started, requestId }: Prepared): Promise<void> {
        const headers = { "x-request-id": requestId }
        const controller = controllerFor(response)
        // Usage is always asked of the provider, for the key's accounting; the client gets the usage chunk only if it asked.
        const asked = isPlainRecord(body.stream_options) ? body.stream_options : {}
        const wantsUsage = asked.include_usage === true
        const call = { ...callBody(body, routed), stream_options: { ...asked, include_usage: true } } as unknown as ChatCompletionRequest
        const slot: Captured = {}
        captured.set(requestId, slot)
        inflight.add(requestId)
        // The usage chunk closes the stream: it is held until the attempt has settled, so it can say which lane answered.
        let last: ChatCompletionChunk | undefined
        const spoken = new Set<number>()
        let outcome = "success"
        let iterator: AsyncIterator<ChatCompletionChunk> | undefined
        try {
            iterator = router.stream(call, { ...routed.options, requestId, signal: controller.signal, memoryScope: key.id })[Symbol.asyncIterator]()
            // Nothing is sent before the first chunk, so a pool failure before the first token is an ordinary error response.
            let next = await iterator.next()
            response.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache", connection: "keep-alive", "x-accel-buffering": "no", ...headers })
            try {
                while (next.done !== true) {
                    const chunk = next.value
                    const hasUsage = chunk.usage !== undefined && chunk.usage !== null
                    if (hasUsage) last = { ...chunk, choices: [] }
                    if (chunk.choices.length > 0 || !hasUsage) await write(response, `data: ${JSON.stringify(plainChunk(chunk, spoken))}\n\n`)
                    if (response.destroyed) {
                        outcome = "cancelled"
                        break
                    }
                    next = await iterator.next()
                }
                if (outcome === "success" && wantsUsage && last !== undefined) await write(response, `data: ${JSON.stringify({ ...last, usage: withRouting(last.usage, slot.served) })}\n\n`)
                if (outcome === "success") response.end("data: [DONE]\n\n")
            } catch (error) {
                // After the first token the status is sent; the failure goes down the stream as an OpenAI error object.
                outcome = `error:${error instanceof AiRouterError ? error.errorClass : "unknown"}`
                if (!response.destroyed) response.end(`data: ${JSON.stringify(errorBody(fromRouterError(error, clock())))}\n\n`)
            }
        } catch (error) {
            outcome = `error:${error instanceof AiRouterError ? error.errorClass : "unknown"}`
            sendError(response, fromRouterError(error, clock()), headers)
        } finally {
            await iterator?.return?.()
            captured.delete(requestId)
            inflight.delete(requestId)
            await record(key, started, outcome, slot.usage, slot.cost)
        }
    }

    /**
     * What the calling key may name, each with the protocols it is served through: `kind` is the first (a profile's first
     * candidate's), `kinds` all of them in the order they are tried; an embeddings name says its vector length.
     */
    function listed(key: StoredKey): ListedModel[] {
        const out = new Map<string, ListedModel>()
        const described = (protocols: readonly Kind[], serves: readonly ("chat" | "embeddings")[], dimensions: number | undefined): Pick<ListedModel, "kind" | "kinds" | "serves" | "dimensions"> => ({
            ...(protocols[0] === undefined ? {} : { kind: protocols[0] }),
            kinds: protocols,
            serves,
            ...(dimensions === undefined ? {} : { dimensions }),
        })
        const catalog = router.catalog()
        for (const profile of catalog.profiles) {
            if (allows(key.profiles, profile.name)) out.set(profile.name, { id: profile.name, object: "model", created: 0, owned_by: "profile", ...described(profile.protocols, profile.serves, profile.dimensions) })
        }
        for (const model of catalog.models) {
            if (!modelAllowed(key, model)) continue
            const serves = (["chat", "embeddings"] as const).filter((operation) => model.capabilities.includes(operation))
            for (const name of [model.id, ...model.aliases]) {
                if (!out.has(name)) out.set(name, { id: name, object: "model", created: 0, owned_by: model.providers.join(","), ...described(model.protocols, serves, model.dimensions) })
            }
        }
        return [...out.values()]
    }

    function sendNativeError(response: ServerResponse, error: GatewayError, headers: Readonly<Record<string, string>> = {}): void {
        send(response, error.status, nativeErrorBody(error), errorHeaders(error, headers))
    }

    /** The headers of an Anthropic client the provider must see: its beta features. */
    function nativeHeaders(request: IncomingMessage): Record<string, string> {
        const beta = request.headers["anthropic-beta"]
        return typeof beta === "string" && beta !== "" ? { "anthropic-beta": beta } : {}
    }

    /** A Messages request answered by an Anthropic provider, its body untouched but for the lane inside `usage`. */
    async function messagesUnary(request: IncomingMessage, response: ServerResponse, { key, body, target: routed, started, requestId }: Prepared): Promise<void> {
        const headers = { "x-request-id": requestId }
        inflight.add(requestId)
        try {
            const result = await router.messages(callBody(body, routed) as unknown as AnthropicMessagesRequest, { ...routed.options, requestId, signal: controllerFor(response).signal, headers: nativeHeaders(request) })
            const routing = result.routing
            const served: Served = { provider: routing.provider, model: routing.model, attempts: routing.attempts, ...(routing.cost === undefined ? {} : { cost: routing.cost }) }
            send(response, 200, { ...result.message, usage: withRouting(result.message.usage, served) }, { ...headers, ...servedHeaders(served) })
            await record(key, started, "success", result.usage, routing.cost)
        } catch (error) {
            await record(key, started, `error:${error instanceof AiRouterError ? error.errorClass : "unknown"}`, undefined, undefined)
            sendNativeError(response, fromRouterError(error, clock()), headers)
        } finally {
            inflight.delete(requestId)
        }
    }

    /** A Messages stream: the provider's own events, the first one naming the lane inside the message's `usage`. */
    async function messagesStream(request: IncomingMessage, response: ServerResponse, { key, body, target: routed, started, requestId }: Prepared): Promise<void> {
        const headers = { "x-request-id": requestId }
        const controller = controllerFor(response)
        const slot: Captured = {}
        captured.set(requestId, slot)
        inflight.add(requestId)
        let outcome = "success"
        let iterator: AsyncIterator<AnthropicStreamEvent> | undefined
        const frame = (event: string, data: string): string => `event: ${event}\ndata: ${data}\n\n`
        try {
            iterator = router.messagesStream(callBody(body, routed) as unknown as AnthropicMessagesRequest, { ...routed.options, requestId, signal: controller.signal, headers: nativeHeaders(request) })[Symbol.asyncIterator]()
            // Nothing is sent before the first event, so a pool failure before the first content is an ordinary error response.
            let next = await iterator.next()
            const first = next.done === true ? undefined : next.value
            response.writeHead(200, {
                "content-type": "text/event-stream; charset=utf-8",
                "cache-control": "no-cache",
                connection: "keep-alive",
                "x-accel-buffering": "no",
                ...headers,
                ...(first === undefined ? {} : { "x-ai-router-provider": first.provider, "x-ai-router-model": first.model }),
            })
            try {
                while (next.done !== true) {
                    const event = next.value
                    let data = event.data
                    if (event.event === "message_start") {
                        const parsed: unknown = JSON.parse(data)
                        if (isPlainRecord(parsed) && isPlainRecord(parsed.message)) data = JSON.stringify({ ...parsed, message: { ...parsed.message, usage: withRouting(parsed.message.usage ?? {}, { provider: event.provider, model: event.model, attempts: 1 }) } })
                    }
                    await write(response, frame(event.event, data))
                    if (response.destroyed) {
                        outcome = "cancelled"
                        break
                    }
                    next = await iterator.next()
                }
                if (outcome === "success") response.end()
            } catch (error) {
                // After the first event the status is sent; the failure goes down the stream as Anthropic's error event.
                outcome = `error:${error instanceof AiRouterError ? error.errorClass : "unknown"}`
                if (!response.destroyed) response.end(frame("error", JSON.stringify(nativeErrorBody(fromRouterError(error, clock())))))
            }
        } catch (error) {
            outcome = `error:${error instanceof AiRouterError ? error.errorClass : "unknown"}`
            sendNativeError(response, fromRouterError(error, clock()), headers)
        } finally {
            await iterator?.return?.()
            captured.delete(requestId)
            inflight.delete(requestId)
            await record(key, started, outcome, slot.usage, slot.cost)
        }
    }

    async function models(request: IncomingMessage, response: ServerResponse, id: string | null): Promise<void> {
        const key = await authenticate(request)
        requireBindings(key)
        const data = listed(key)
        if (id === null) {
            send(response, 200, { object: "list", data })
            return
        }
        const found = data.find((entry) => entry.id === id)
        if (found === undefined) throw new GatewayError(404, "model_not_found", `the model "${id}" does not exist`)
        send(response, 200, found)
    }

    async function isAdmin(request: IncomingMessage): Promise<boolean | null> {
        const token = await options.adminToken?.()
        if (token === undefined || token.trim() === "") return null
        const given = bearer(request)
        return given !== undefined && sameSecret(given, token.trim())
    }

    async function health(request: IncomingMessage, response: ServerResponse): Promise<void> {
        const snapshot = await router.health()
        const up = snapshot.providers.some((provider) => provider.breaker !== "open" && provider.keys.some((key) => key.breaker !== "open" && !key.disabled))
        const body = { status: up ? "ok" : "degraded" }
        // The pool's detail (provider ids, key aliases, breakers) is the operator's: it needs the admin token.
        send(response, 200, (await isAdmin(request)) === true ? { ...body, pool: snapshot } : body)
    }

    function adminFailure(error: unknown): GatewayError {
        if (!(error instanceof KeyAdminError)) throw error
        if (error.code === "not_found") return new GatewayError(404, "key_not_found", error.message)
        if (error.code === "revoked") return new GatewayError(409, "key_revoked", error.message)
        if (error.code === "mounted") return new GatewayError(409, "key_mounted", error.message)
        return new GatewayError(400, "invalid_key_spec", error.message)
    }

    async function adminApi(request: IncomingMessage, response: ServerResponse, path: string, url: URL): Promise<void> {
        const allowed = await isAdmin(request)
        if (allowed === null) throw new GatewayError(403, "admin_disabled", "the admin API is off: no admin token is configured")
        if (!allowed) throw new GatewayError(401, "invalid_admin_token", "send the admin token as Authorization: Bearer <token>")
        const method = request.method ?? "GET"
        const parts = path.split("/").slice(3)
        try {
            if (parts.length === 0) {
                if (method === "GET") {
                    send(response, 200, { object: "list", data: await admin.list() })
                    return
                }
                if (method === "POST") {
                    send(response, 201, await admin.create((await readBody(request, maxBody)) as KeySpec))
                    return
                }
            }
            const [id, action] = parts
            if (id !== undefined && parts.length === 1) {
                if (method === "GET") {
                    send(response, 200, await admin.get(id))
                    return
                }
                if (method === "PATCH") {
                    const patch = await readBody(request, maxBody)
                    if (!isPlainRecord(patch)) throw new GatewayError(400, "invalid_key_spec", "the update must be a JSON object")
                    send(response, 200, await admin.update(id, patch))
                    return
                }
            }
            if (id !== undefined && parts.length === 2) {
                if (action === "revoke" && method === "POST") {
                    send(response, 200, await admin.revoke(id))
                    return
                }
                if (action === "rotate" && method === "POST") {
                    send(response, 200, await admin.rotate(id))
                    return
                }
                if (action === "usage" && method === "GET") {
                    const from = url.searchParams.get("from")
                    const to = url.searchParams.get("to")
                    send(response, 200, await admin.usage(id, { ...(from === null ? {} : { from }), ...(to === null ? {} : { to }) }))
                    return
                }
            }
        } catch (error) {
            throw error instanceof GatewayError ? error : adminFailure(error)
        }
        throw new GatewayError(404, "not_found", `no admin route ${method} ${path}`)
    }

    async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
        const url = new URL(request.url ?? "/", "http://gateway.local")
        const path = url.pathname.replace(/\/+$/, "") || "/"
        const method = request.method ?? "GET"
        const only = (wanted: string): void => {
            if (method !== wanted) throw new GatewayError(405, "method_not_allowed", `${path} answers ${wanted} only`)
        }
        if (path === "/health") {
            only("GET")
            await health(request, response)
            return
        }
        if (path === "/admin/keys" || path.startsWith("/admin/keys/")) {
            await adminApi(request, response, path, url)
            return
        }
        if (path === "/v1/models" || path.startsWith("/v1/models/")) {
            only("GET")
            await models(request, response, path === "/v1/models" ? null : decodeURIComponent(path.slice("/v1/models/".length)))
            return
        }
        if (path === "/v1/chat/completions" || path === "/v1/embeddings") {
            only("POST")
            const operation = path === "/v1/embeddings" ? "embeddings" : "chat"
            const prepared = await prepare(await authenticate(request), request, operation)
            if (operation === "chat" && prepared.body.stream === true) await stream(response, prepared)
            else await unary(response, operation, prepared)
            return
        }
        if (path === "/v1/messages") {
            // A client of the Messages API reads refusals in Anthropic's error shape.
            try {
                only("POST")
                const prepared = await prepare(await authenticate(request), request, "chat", true)
                if (prepared.body.stream === true) await messagesStream(request, response, prepared)
                else await messagesUnary(request, response, prepared)
            } catch (error) {
                if (!(error instanceof GatewayError) || response.headersSent) throw error
                sendNativeError(response, error)
            }
            return
        }
        throw new GatewayError(404, "not_found", `no route ${method} ${path}`)
    }

    async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
        try {
            await checked
            await route(request, response)
        } catch (error) {
            if (response.headersSent) {
                response.destroy()
                report(error)
                return
            }
            if (error instanceof GatewayError) sendError(response, error)
            else {
                report(error)
                sendError(response, new GatewayError(500, "internal_error", "the gateway failed"))
            }
        }
    }

    return {
        admin,
        ready: () => checked,
        handle,
        async listen(port, host = "127.0.0.1") {
            await checked
            const server = createServer((request, response) => {
                void handle(request, response)
            })
            servers.add(server)
            await new Promise<void>((resolve, reject) => {
                server.once("error", reject)
                server.listen(port, host, () => {
                    server.off("error", reject)
                    resolve()
                })
            })
            const address = server.address() as AddressInfo
            const shown = address.family === "IPv6" ? `[${address.address}]` : address.address
            return { port: address.port, host: address.address, url: `http://${shown}:${String(address.port)}` }
        },
        async close() {
            unsubscribe()
            await Promise.all(
                [...servers].map(
                    (server) =>
                        new Promise<void>((resolve) => {
                            server.close(() => {
                                resolve()
                            })
                            server.closeAllConnections()
                        }),
                ),
            )
            servers.clear()
        },
    }
}
