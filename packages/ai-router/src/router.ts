import { isPlainRecord } from "@starci/common"
import { AttemptError } from "./attempt.ts"
import { classifyFailure } from "./classify.ts"
import { availableModels } from "./known-models.ts"
import { buildCatalog, isLocal, prune, pruneDefaults, resolvePolicy, resolveSettings, validateConfig } from "./config.ts"
import type { ResolvedPolicy, Settings } from "./config.ts"
import { AiRouterError, isRetryable, scrub } from "./errors.ts"
import type { AttemptFailure } from "./errors.ts"
import { Emitter } from "./events.ts"
import { outcomeOfFailure, outcomeOfStatus, redirectMessage, SENT_ONCE } from "./outcome.ts"
import { readRateLimit } from "./headers.ts"
import type { RateLimitInfo } from "./headers.ts"
import { PoolState } from "./pool.ts"
import type { Blacklisted, Lane, Need, Pick } from "./pool.ts"
import { truncateVector } from "./vectors.ts"
import { baseUrlOf, isUnbilledServerError, presetOf } from "./providers.ts"
import { resolveSecret } from "./secrets.ts"
import { readChunk, readCompletion, readEmbeddings, readUsage, vectorLength } from "./shapes.ts"
import { parseSse } from "./sse.ts"
import type { SseEvent } from "./sse.ts"
import { shapeRequest } from "./model-request.ts"
import { MemoryStateStore } from "./store.ts"
import type {
    AiRouter,
    AnthropicMessagesRequest,
    AnthropicStreamEvent,
    CallOptions,
    Capability,
    ChatCompletionChunk,
    ChatCompletionRequest,
    ErrorClass,
    FetchLike,
    LivePool,
    LiveRouter,
    ModelPolicy,
    Operation,
    PoolConfig,
    RequestOutcome,
    RouterCatalog,
    RoutingInfo,
    Usage,
} from "./types.ts"
import { wireOf } from "./wire/index.ts"
import type { WireRequest } from "./wire/index.ts"
import { nativeItems, nativeRequest, nativeUsage } from "./wire/native.ts"
import type { Streamed } from "./wire/native.ts"

const BUSY_POLL_MS = 250
const ERROR_BODY_LIMIT = 4096
const NO_PROVIDER = "the pool holds no provider"

/** The lanes a call was given, the revision of the pool they were made at, and whether it speaks the Anthropic protocol untranslated. */
interface Route {
    readonly lanes: readonly Lane[]
    readonly revision: number
    readonly native: boolean
}

/** One call's lifetime: its deadline, its cancellation, the pairs it tried and the failures it met. */
class Call {
    readonly requestId: string
    readonly operation: Operation
    readonly policy: ResolvedPolicy
    readonly need: Need
    readonly route: Route
    readonly started = Date.now()
    readonly deadlineAt: number
    readonly controller = new AbortController()
    readonly tried = { lanes: new Set<string>(), pairs: new Set<string>(), providers: new Set<string>() }
    readonly failures: AttemptFailure[] = []
    attempts = 0
    transientFailures = 0
    cause: "cancelled" | "deadline" | null = null
    readonly #timer: ReturnType<typeof setTimeout>
    readonly #signal: AbortSignal | undefined
    readonly #onAbort = (): void => {
        this.#abort("cancelled")
    }

    constructor(operation: Operation, requestId: string, policy: ResolvedPolicy, need: Need, route: Route, signal: AbortSignal | undefined) {
        this.operation = operation
        this.requestId = requestId
        this.policy = policy
        this.need = need
        this.route = route
        this.deadlineAt = this.started + policy.deadlineMs
        this.#timer = setTimeout(() => {
            this.#abort("deadline")
        }, policy.deadlineMs)
        this.#signal = signal
        if (signal?.aborted === true) this.#abort("cancelled")
        else signal?.addEventListener("abort", this.#onAbort, { once: true })
    }

    #abort(cause: "cancelled" | "deadline"): void {
        if (this.controller.signal.aborted) return
        this.cause = cause
        this.controller.abort(new AttemptError(cause, cause === "cancelled" ? "the call was cancelled" : "the call passed its deadline"))
    }

    /** The error a stopped call throws. */
    stopped(): AiRouterError {
        const cause = this.cause ?? "cancelled"
        return this.error(cause, cause === "cancelled" ? "the call was cancelled" : `the call passed its ${String(this.policy.deadlineMs)} ms deadline`)
    }

    /** Builds the call's error with every attempt it made. */
    error(errorClass: ErrorClass, message: string, extra: { retryAt?: number; status?: number; afterFirstToken?: boolean } = {}): AiRouterError {
        const last = this.failures.at(-1)
        return new AiRouterError({
            errorClass,
            message,
            requestId: this.requestId,
            attempts: [...this.failures],
            // An attempt that began and whose end nobody noted may have been done as well.
            outcome: this.attempts > this.failures.length || this.failures.some(({ outcome }) => outcome === "unknown") ? "unknown" : "not_made",
            ...(last === undefined ? {} : { provider: last.provider, key: last.key, model: last.model }),
            ...extra,
        })
    }

    /** Stops the timers and listeners of the call. */
    dispose(): void {
        clearTimeout(this.#timer)
        this.#signal?.removeEventListener("abort", this.#onAbort)
    }
}

/** One attempt's abort controller: it follows the call and adds the attempt's own timeout. */
class AttemptScope {
    readonly controller = new AbortController()
    cause: ErrorClass | null = null
    /** The key value this attempt sends, held only to scrub it from error messages and fingerprint a blacklist. */
    secret: string | undefined
    /** True from the moment a request of this attempt was handed to `fetch`: what fails before that was not made. */
    sent = false
    #timer: ReturnType<typeof setTimeout> | undefined
    readonly #call: Call
    readonly #follow = (): void => {
        this.cause = this.#call.cause
        this.controller.abort(this.#call.controller.signal.reason)
    }

    constructor(call: Call, timeoutMs: number) {
        this.#call = call
        if (call.controller.signal.aborted) this.#follow()
        else call.controller.signal.addEventListener("abort", this.#follow, { once: true })
        this.arm(timeoutMs)
    }

    /** Restarts the attempt's timeout. */
    arm(timeoutMs: number): void {
        clearTimeout(this.#timer)
        this.#timer = setTimeout(() => {
            if (this.controller.signal.aborted) return
            this.cause = "timeout"
            this.controller.abort(new AttemptError("timeout", `the attempt passed its ${String(timeoutMs)} ms timeout`))
        }, timeoutMs)
    }

    /** Turns whatever an attempt threw into an `AttemptError`, naming an abort by its cause. `outcome` is what an error of the request itself says; any other, such as one of the state store after the answer came, says nothing. */
    classify(error: unknown, outcome: RequestOutcome = "unknown"): AttemptError {
        const failure =
            error instanceof AttemptError
                ? error
                : this.cause !== null
                  ? new AttemptError(this.cause, this.cause === "timeout" ? "the attempt timed out" : `the call was ${this.cause === "deadline" ? "past its deadline" : "cancelled"}`)
                  : new AttemptError("network", error instanceof Error ? error.message : "the request failed", { outcome })
        // Whatever a provider echoed, the key value never leaves the attempt.
        return failure.with({
            message: this.secret === undefined ? failure.message : scrub(failure.message, [this.secret]),
            outcome: this.sent ? failure.outcome : "not_made",
        })
    }

    /** Stops the timer and the call listener. */
    dispose(): void {
        clearTimeout(this.#timer)
        this.#call.controller.signal.removeEventListener("abort", this.#follow)
    }
}

function textOf(content: ChatCompletionRequest["messages"][number]["content"]): string {
    if (content === null) return ""
    if (typeof content === "string") return content
    return content.map((part) => part.text ?? "").join("")
}

function estimateTokens(text: string): number {
    return Math.ceil(text.length / 4)
}

function chatNeed(request: ChatCompletionRequest, streaming: boolean, policy: ResolvedPolicy): Need {
    const capabilities = new Set<Capability>(["chat", ...policy.require])
    if (streaming) capabilities.add("streaming")
    if (request.tools !== undefined && request.tools.length > 0) capabilities.add("tools")
    if (request.response_format !== undefined && request.response_format.type !== "text") capabilities.add("json")
    return {
        capabilities: [...capabilities],
        promptTokens: estimateTokens(request.messages.map((message) => textOf(message.content)).join("\n")),
        outputTokens: request.max_completion_tokens ?? request.max_tokens ?? 0,
        oneIdentity: policy.pinned,
        dimensions: null,
    }
}

/** What a request in the Anthropic Messages shape needs of a lane. */
function messagesNeed(request: AnthropicMessagesRequest, streaming: boolean, policy: ResolvedPolicy): Need {
    const capabilities = new Set<Capability>(["chat", ...policy.require])
    if (streaming) capabilities.add("streaming")
    if (request.tools !== undefined && request.tools.length > 0) capabilities.add("tools")
    return {
        capabilities: [...capabilities],
        promptTokens: estimateTokens(JSON.stringify([request.system ?? "", request.messages])),
        outputTokens: request.max_tokens ?? 0,
        oneIdentity: policy.pinned,
        dimensions: null,
    }
}

function hasToken(chunk: ChatCompletionChunk): boolean {
    return chunk.choices.some((choice) =>
        Object.entries(choice.delta).some(([field, value]) => field !== "role" && value !== null && value !== undefined && value !== "" && !(Array.isArray(value) && value.length === 0)),
    )
}

function statusOf(error: AttemptError): { status?: number } {
    return error.status === undefined ? {} : { status: error.status }
}

/** True when another key, provider or model may be asked: the class allows it, and the provider surely did not do this one, unless the policy allows repeats. */
function mayGoOn(call: Call, failure: AttemptError): boolean {
    return isRetryable(failure.errorClass) && (failure.outcome === "not_made" || call.policy.repeatUnknown)
}

/** The error of a call that stops at this failure. */
function ended(call: Call, failure: AttemptError): AiRouterError {
    const why = failure.outcome === "unknown" && isRetryable(failure.errorClass) ? "; the provider may have done it all the same, so nobody else was asked" : ""
    return call.error(failure.errorClass, `${failure.message}${why}`, statusOf(failure))
}

/** The failure an error body describes: its class by the provider's kind, its message, its code and quota window. One without a status came inside a 200, after the provider had taken the request: its outcome is unknown, whatever it names. */
function failureOf(lane: Lane, status: number | undefined, body: unknown, info: RateLimitInfo | null, fallback: string, shouldRetry: string | null = null): AttemptError {
    const { kind } = presetOf(lane.provider)
    const classified = classifyFailure(kind, status, body)
    const root: unknown = Array.isArray(body) ? body[0] : body
    const error = isPlainRecord(root) && isPlainRecord(root.error) ? root.error : root
    const detail = isPlainRecord(error) && typeof error.message === "string" ? error.message : typeof body === "string" && body !== "" ? body : fallback
    const message = status === undefined ? detail : `HTTP ${String(status)}: ${detail}`
    return new AttemptError(classified.errorClass, message, {
        ...(status === undefined ? {} : { status, outcome: outcomeOfStatus(status, { body, shouldRetry }, { kind, unbilled: isUnbilledServerError(kind, baseUrlOf(lane.provider), status) }) }),
        info,
        ...(classified.code === undefined ? {} : { code: classified.code }),
        ...(classified.window === undefined ? {} : { window: classified.window }),
    })
}

async function errorOf(lane: Lane, response: Response): Promise<AttemptError> {
    const info = readRateLimit(response.headers, Date.now())
    const redirect = redirectMessage(response)
    if (redirect !== undefined) {
        // The page of a redirect is not the provider's word on the request.
        await response.body?.cancel().catch(() => undefined)
        return failureOf(lane, response.status, "", info, redirect)
    }
    let text = ""
    try {
        text = (await response.text()).slice(0, ERROR_BODY_LIMIT)
    } catch {
        // An unreadable body: the status alone decides.
    }
    let body: unknown = text
    try {
        body = JSON.parse(text)
    } catch {
        // Not JSON: the raw text is the message.
    }
    return failureOf(lane, response.status, body, info, response.statusText || "the provider refused the request", response.headers.get("x-should-retry"))
}

function blacklistMessage(blacklisted: Blacklisted, models: readonly string[]): string {
    const keys = blacklisted.keys.length === 0 ? "" : ` keys ${blacklisted.keys.join(", ")}`
    const budgets = blacklisted.budgets.length === 0 ? "" : ` budget of ${blacklisted.budgets.join(", ")}`
    const what = blacklisted.reason === "quota" ? "quota or budget is spent" : "secret was refused or is missing"
    return `every key serving ${models.join(", ")} is blacklisted (${what}):${keys}${budgets}`
}

/** What is read from the pool and made again when it is replaced. */
interface View<P extends string> {
    readonly config: PoolConfig<P>
    readonly catalog: RouterCatalog
    readonly anthropicProviders: readonly string[]
}

function viewOf<P extends string>(config: PoolConfig<P>): View<P> {
    return {
        config,
        // A pool without a provider has nothing to list, whatever profiles it declares.
        catalog: buildCatalog(config.providers.length === 0 ? { providers: [] } : config),
        anthropicProviders: config.providers.filter((provider) => presetOf(provider).protocol === "anthropic").map((provider) => provider.id),
    }
}

/**
 * The fixed part of `fixed` with the changing part of `pool`, its arrays copied: a caller who changes its own changes
 * nothing here. A provider left without a key is out, and so is what a policy names that no provider left serves, a
 * profile with nothing left included: a key that was removed must never stay in use because something still names it.
 */
function livePool<P extends string>(fixed: PoolConfig<P>, pool: LivePool<P>): PoolConfig<P> {
    const providers = pool.providers
        .filter((provider) => provider.keys.length > 0 || isLocal(provider))
        .map((provider) => ({ ...provider, keys: [...provider.keys], models: [...provider.models] }))
    const config: PoolConfig<P> = { ...fixed, providers }
    delete (config as { defaults?: unknown }).defaults
    delete (config as { profiles?: unknown }).profiles
    if (providers.length === 0) return config
    const defaults = pool.defaults === undefined ? undefined : pruneDefaults(config, pool.defaults)
    const profiles = Object.entries<ModelPolicy>(pool.profiles ?? {}).flatMap(([name, policy]) => {
        const kept = prune(config, policy, pool.defaults)
        return kept === null ? [] : [[name, kept] as const]
    })
    return { ...config, ...(defaults === undefined ? {} : { defaults }), ...(pool.profiles === undefined ? {} : { profiles: Object.fromEntries(profiles) as Record<P, ModelPolicy> }) }
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null
}

/** The key aliases a refused pool names under each provider id, null where its keys cannot be read; null when nothing of the pool can. */
function namedBy(pool: unknown): Map<string, Set<unknown> | null> | null {
    if (!isObject(pool) || !Array.isArray(pool.providers)) return null
    const named = new Map<string, Set<unknown> | null>()
    for (const entry of pool.providers as readonly unknown[]) {
        if (!isObject(entry) || typeof entry.id !== "string") continue
        const seen = named.get(entry.id)
        if (!Array.isArray(entry.keys) || seen === null) {
            named.set(entry.id, null)
            continue
        }
        const aliases = seen ?? new Set()
        for (const key of entry.keys as readonly unknown[]) if (isObject(key)) aliases.add(key.alias ?? key.ref)
        named.set(entry.id, aliases)
    }
    return named
}

/**
 * The old pool without every provider and key alias a refused pool does not name, so a removed key never stays in use.
 * What is left is the old configuration: nothing of the refused one, a new secret included, is taken, since it could
 * be sent to an old address. Null when the refused pool cannot be read, and nothing is known.
 */
function stillNamed<P extends string>(old: PoolConfig<P>, pool: unknown): LivePool<P> | null {
    const named = namedBy(pool)
    if (named === null) return null
    const providers = old.providers.flatMap((provider) => {
        if (!named.has(provider.id)) return []
        const aliases = named.get(provider.id)
        if (!aliases) return [provider]
        return [{ ...provider, keys: provider.keys.filter((key) => aliases.has("ref" in key ? (key.alias ?? key.ref) : key.alias)) }]
    })
    return { providers, ...(old.defaults === undefined ? {} : { defaults: old.defaults }), ...(old.profiles === undefined ? {} : { profiles: old.profiles }) }
}

/** The refusal of a replace, saying what became of the pool. Only a refusal of the router is quoted: it names ids and aliases, never a value. */
function refusal(error: unknown, cut: boolean): AiRouterError {
    const known = error instanceof AiRouterError
    const became = cut ? "the pool stays, without the keys the new one does not name" : "the pool stays as it was"
    return new AiRouterError({ errorClass: known ? error.errorClass : "config", message: `${known ? error.message : "the pool cannot be read"}; ${became}` })
}

/** Creates a router over a pool of providers, keys and models. The pool is validated now; keys are read per attempt. */
export function createRouter<P extends string = string>(config: PoolConfig<P>): AiRouter<P> {
    validateConfig(config)
    return buildRouter(config, false).router
}

/**
 * Creates a router whose providers, keys, defaults and profiles `replace` changes while it runs. It may stand with no
 * provider: every call then fails `no_candidate`. A profile or model it has not got right now is `no_candidate` too.
 */
export function createLiveRouter<P extends string = string>(config: PoolConfig<P>): LiveRouter<P> {
    const first = livePool(config, config)
    validateConfig(first, { allowEmpty: true })
    const { router, swap, current } = buildRouter(first, true)
    return {
        ...router,
        replace(pool) {
            let next: PoolConfig<P>
            try {
                next = livePool(config, pool)
                validateConfig(next, { allowEmpty: true })
            } catch (error) {
                const left = stillNamed(current(), pool)
                if (left !== null) swap(livePool(config, left))
                throw refusal(error, left !== null)
            }
            swap(next)
        },
    }
}

/** The router over a validated pool, and the swap of that pool for another validated one. */
function buildRouter<P extends string>(config: PoolConfig<P>, live: boolean): { router: AiRouter<P>; swap: (next: PoolConfig<P>) => void; current: () => PoolConfig<P> } {
    const settings: Settings = resolveSettings(config)
    const emitter = new Emitter()
    const state = new PoolState(config.providers, settings, config.store ?? new MemoryStateStore(), emitter)
    const fetchImpl: FetchLike = config.fetch ?? ((input, init) => fetch(input, init))
    const random = config.random ?? Math.random
    let view = viewOf(config)

    function swap(next: PoolConfig<P>): void {
        // Everything is made before anything is assigned, so the pool changes in one step.
        const made = viewOf(next)
        view = made
        state.replace(next.providers)
    }

    /** The call's options with its providers narrowed to those that speak the Anthropic protocol. */
    function nativeOptions(options: CallOptions<P>): CallOptions<P> {
        const asked = options.policy?.providers
        const { anthropicProviders } = view
        // On a live pool an asked provider it lacks stays in the list, so the policy refuses the call by that name as `chat` does.
        const absent = live && asked !== undefined ? asked.filter((id) => !view.config.providers.some((provider) => provider.id === id)) : []
        return { ...options, policy: { ...options.policy, providers: asked === undefined ? anthropicProviders : [...anthropicProviders.filter((id) => asked.includes(id)), ...absent] } }
    }

    // The policy is resolved at once, so a bad profile or model throws from the call itself; the clock starts at start().
    function prepare(operation: Operation, model: string | undefined, options: CallOptions<P>, need: (policy: ResolvedPolicy) => Need, native = false): { requestId: string; start: () => Call } {
        // Before the policy: with no provider, no profile or model of it can be judged.
        if (view.config.providers.length === 0) throw new AiRouterError({ errorClass: "no_candidate", message: NO_PROVIDER })
        const policy = resolvePolicy(view.config, options, model, live)
        const callNeed = need(policy)
        const route: Route = { lanes: state.lanes(policy, callNeed), revision: state.revision, native }
        const requestId = options.requestId ?? globalThis.crypto.randomUUID()
        return {
            requestId,
            start: () => {
                state.totals.requests++
                return new Call(operation, requestId, policy, callNeed, route, options.signal)
            },
        }
    }

    async function next(call: Call): Promise<Pick> {
        for (;;) {
            if (call.controller.signal.aborted) throw call.stopped()
            if (call.route.lanes.length === 0) {
                const dimensions = call.need.dimensions === null ? "" : ` at ${String(call.need.dimensions)} dimensions`
                throw call.error("no_candidate", `no provider serves ${call.policy.models.join(", ")} with ${call.need.capabilities.join(", ")}${dimensions} within its context window and budget`)
            }
            if (call.attempts >= call.policy.maxAttempts) {
                const last = call.failures.at(-1)
                throw call.error(last?.errorClass ?? "no_candidate", `all ${String(call.attempts)} attempts failed; last: ${last?.message ?? "none"}`, last?.status === undefined ? {} : { status: last.status })
            }
            const revision = state.revision
            const lanes = revision === call.route.revision ? call.route.lanes : state.current(call.route.lanes, call.need, call.route.native)
            if (lanes.length === 0) {
                const last = call.failures.at(-1)
                const why = view.config.providers.length === 0 ? NO_PROVIDER : "no key this call could use is in the pool any more"
                throw call.error("no_candidate", `${why}${last === undefined ? "" : `; last: ${last.message}`}`)
            }
            const picked = await state.pick(lanes, call.need, call.tried, call.policy.timeoutMs + 1000)
            // The pool was replaced while the pick was made: it may hold a key that has gone.
            if (revision !== state.revision) {
                if ("lane" in picked) await state.release(picked.lane, picked.leases)
                continue
            }
            if ("lane" in picked) return picked
            const now = Date.now()
            if (picked.waitUntil > call.deadlineAt) {
                const retryAt = Number.isFinite(picked.waitUntil) ? { retryAt: picked.waitUntil } : {}
                // Every key is out for its own reason, past the deadline: the call fails at once and says why.
                if (picked.blacklisted !== null) throw call.error(picked.blacklisted.reason, blacklistMessage(picked.blacklisted, call.policy.models), retryAt)
                const last = call.failures.at(-1)
                const message = `no candidate is usable before the deadline${last === undefined ? "" : `; last: ${last.message}`}`
                throw call.error(last?.errorClass ?? "no_candidate", message, retryAt)
            }
            try {
                await state.waitForCapacity(picked.busy ? BUSY_POLL_MS : picked.waitUntil - now, call.controller.signal)
            } catch {
                throw call.stopped()
            }
        }
    }

    async function backoff(call: Call, errorClass: ErrorClass): Promise<void> {
        // Rate, quota and auth failures belong to one key; the next key owes them no wait. Transient ones back off.
        if (errorClass === "rate_limit" || errorClass === "quota" || errorClass === "auth") return
        call.transientFailures++
        const { baseMs, factor, maxMs } = settings.backoff
        const delay = Math.min(maxMs, baseMs * factor ** (call.transientFailures - 1)) * (0.5 + random() * 0.5)
        try {
            await new Promise<void>((resolve, reject) => {
                const signal = call.controller.signal
                const timer = setTimeout(() => {
                    signal.removeEventListener("abort", stop)
                    resolve()
                }, delay)
                const stop = (): void => {
                    clearTimeout(timer)
                    reject(new Error("stopped"))
                }
                if (signal.aborted) stop()
                else signal.addEventListener("abort", stop, { once: true })
            })
        } catch {
            throw call.stopped()
        }
    }

    function headers(lane: Lane, secret: string | undefined, call: Call, options: CallOptions<P>, accept: string): Record<string, string> {
        const wire = wireOf(lane.provider, lane.model)
        const out: Record<string, string> = {}
        // Neither the provider's headers nor the caller's may carry or replace the secret's header.
        for (const [name, value] of Object.entries({ ...lane.provider.headers, ...options.headers })) {
            // Names are lower-cased, so `Anthropic-Version` and the wire's `anthropic-version` are one header, not two.
            const lower = name.toLowerCase()
            if (lower !== "authorization" && !wire.secretHeaders.includes(lower)) out[lower] = value
        }
        return {
            ...out,
            "content-type": "application/json",
            accept,
            ...(secret === undefined ? {} : wire.headers(secret, lane.provider)),
            "x-request-id": call.requestId,
            "idempotency-key": call.requestId,
        }
    }

    /** Sends one attempt; `context` is what the lane's adapter needs again to read the answer. */
    async function open(call: Call, pick: Pick, scope: AttemptScope, operation: "chat" | "stream" | "embeddings", body: Record<string, unknown>, options: CallOptions<P>, native = false): Promise<{ response: Response; context: unknown }> {
        const secret = await resolveSecret(pick.lane.key)
        // A self-hosted endpoint may need no key: an unset one sends no credentials and is never blacklisted as missing.
        if (secret === undefined && !presetOf(pick.lane.provider).local) throw new AttemptError("auth", `key ${pick.lane.key.alias} resolved to no value`, { missingKey: true })
        scope.secret = secret
        const wire = wireOf(pick.lane.provider, pick.lane.model)
        // A chat request is shaped for the model that serves this attempt: the next lane may need another shape.
        const streaming = operation === "stream"
        const truncating = pick.lane.model.truncate !== undefined
        if (operation === "embeddings" && truncating && body.encoding_format === "base64") throw new AttemptError("invalid_request", `model ${pick.lane.model.id} truncates vectors, which it answers as float lists only`)
        // A truncating model is asked for its own vector: the router cuts it, so the endpoint's `dimensions` is never relied on.
        const embedBody = truncating ? Object.fromEntries(Object.entries(body).filter(([field]) => field !== "dimensions")) : body
        let request: WireRequest =
            operation === "embeddings"
                ? wire.embeddings(embedBody, pick.lane.model.id)
                : native
                  ? nativeRequest(shapeRequest(body, pick.lane.model, true), pick.lane.model, streaming)
                  : wire.chat(shapeRequest(body, pick.lane.model), pick.lane.model, streaming, pick.lane.provider, options.memoryScope)
        const post = async (sent: WireRequest): Promise<Response> => {
            const base = baseUrlOf(pick.lane.provider)
            scope.sent = true
            try {
                return await fetchImpl(`${sent.native === true ? base.replace(/\/v1$/, "") : base}${sent.path}`, {
                    ...SENT_ONCE,
                    headers: headers(pick.lane, secret, call, options, operation === "stream" ? "text/event-stream" : "application/json"),
                    body: JSON.stringify(sent.body),
                    signal: scope.controller.signal,
                })
            } catch (error) {
                throw scope.classify(error, outcomeOfFailure(error))
            }
        }
        let response = await post(request)
        // The OpenAI embeddings path is absent on this server (404): ask in its own API. A 404 that means a missing model answers 404 there too, and is classified from that answer.
        if (operation === "embeddings" && response.status === 404 && wire.embeddingsFallback !== undefined) {
            await response.body?.cancel().catch(() => undefined)
            request = wire.embeddingsFallback(embedBody, pick.lane.model.id)
            response = await post(request)
        }
        if (!response.ok) throw await errorOf(pick.lane, response)
        return { response, context: request.context }
    }

    /** How long an attempt on this lane waits for its first answer or token: the policy's timeout, or the provider's longer wait for a model to load. */
    function firstWaitMs(lane: Lane, call: Call): number {
        return Math.max(call.policy.timeoutMs, lane.provider.firstTokenTimeoutMs ?? presetOf(lane.provider).firstTokenTimeoutMs ?? 0)
    }

    function begin(call: Call, pick: Pick): void {
        call.attempts++
        call.tried.lanes.add(pick.lane.id)
        call.tried.pairs.add(pick.lane.pair)
        call.tried.providers.add(pick.lane.provider.id)
        state.count(pick.lane)
    }

    async function fail(call: Call, pick: Pick, error: AttemptError, secret: string | undefined, latencyMs: number, content: unknown): Promise<void> {
        // Noted before the store is asked: one that is away must not hide that a request may have been done.
        call.failures.push({
            provider: pick.lane.provider.id,
            key: pick.lane.key.alias,
            model: pick.lane.model.id,
            errorClass: error.errorClass,
            message: error.message,
            outcome: error.outcome,
            ...(error.status === undefined ? {} : { status: error.status }),
        })
        await state.failed(pick.lane, error, secret)
        emitter.emit("attempt", {
            type: "attempt",
            requestId: call.requestId,
            operation: call.operation,
            attempt: call.attempts,
            provider: pick.lane.provider.id,
            key: pick.lane.key.alias,
            model: pick.lane.model.id,
            latencyMs,
            outcome: "failure",
            errorClass: error.errorClass,
            ...(error.status === undefined ? {} : { status: error.status }),
            ...(settings.includeContent ? { content: { request: content } } : {}),
        })
    }

    async function succeed(call: Call, pick: Pick, info: RateLimitInfo | null, latencyMs: number, usage: Usage | undefined, content: { request: unknown; response?: unknown }): Promise<RoutingInfo> {
        const cost = await state.succeeded(pick.lane, info, latencyMs, usage)
        emitter.emit("attempt", {
            type: "attempt",
            requestId: call.requestId,
            operation: call.operation,
            attempt: call.attempts,
            provider: pick.lane.provider.id,
            key: pick.lane.key.alias,
            model: pick.lane.model.id,
            latencyMs,
            outcome: "success",
            ...(usage === undefined ? {} : { usage }),
            ...(cost === undefined ? {} : { cost }),
            ...(settings.includeContent ? { content } : {}),
        })
        return {
            requestId: call.requestId,
            provider: pick.lane.provider.id,
            key: pick.lane.key.alias,
            model: pick.lane.model.id,
            attempts: call.attempts,
            latencyMs: Date.now() - call.started,
            ...(cost === undefined ? {} : { cost }),
        }
    }

    function settle(call: Call, routing: RoutingInfo | null, error: AiRouterError | null): void {
        if (routing !== null) state.totals.succeeded++
        else state.totals.failed++
        emitter.emit("request", {
            type: "request",
            requestId: call.requestId,
            operation: call.operation,
            outcome: routing === null ? "failure" : "success",
            attempts: call.attempts,
            latencyMs: Date.now() - call.started,
            ...(routing === null ? {} : { provider: routing.provider, key: routing.key, model: routing.model }),
            ...(error === null ? {} : { errorClass: error.errorClass }),
        })
        call.dispose()
    }

    function toRouterError(call: Call, error: unknown): AiRouterError {
        if (error instanceof AiRouterError) return error
        return call.error("network", error instanceof Error ? error.message : "the call failed")
    }

    async function unary<T>(call: Call, operation: "chat" | "embeddings", body: Record<string, unknown>, options: CallOptions<P>, parse: (json: Record<string, unknown>, lane: Lane, context: unknown) => { value: T; usage: Usage | undefined }, native = false): Promise<{ value: T; routing: RoutingInfo }> {
        try {
            for (;;) {
                const pick = await next(call)
                begin(call, pick)
                const scope = new AttemptScope(call, firstWaitMs(pick.lane, call))
                const started = Date.now()
                try {
                    const { response, context } = await open(call, pick, scope, operation, body, options, native)
                    let json: unknown
                    try {
                        json = await response.json()
                    } catch (error) {
                        throw scope.cause === null ? new AttemptError("transient", "the provider answered a body that is not JSON") : scope.classify(error)
                    }
                    if (!isPlainRecord(json) && !Array.isArray(json)) throw new AttemptError("transient", "the provider answered a body that is not an object")
                    // An error inside a 200 body (OpenRouter does this) is classified like an error status.
                    if (!isPlainRecord(json) || (json.error !== undefined && json.error !== null)) throw failureOf(pick.lane, undefined, json, null, "the provider answered an error")
                    const parsed = parse(json, pick.lane, context)
                    const latencyMs = Date.now() - started
                    const routing = await succeed(call, pick, readRateLimit(response.headers, Date.now()), latencyMs, parsed.usage, { request: body, response: json })
                    settle(call, routing, null)
                    return { value: parsed.value, routing }
                } catch (error) {
                    const failure = scope.classify(error)
                    await fail(call, pick, failure, scope.secret, Date.now() - started, body)
                    if (failure.errorClass === "cancelled" || failure.errorClass === "deadline") throw call.stopped()
                    if (!mayGoOn(call, failure)) throw ended(call, failure)
                    await backoff(call, failure.errorClass)
                } finally {
                    scope.dispose()
                    await state.release(pick.lane, pick.leases)
                }
            }
        } catch (error) {
            const routerError = toRouterError(call, error)
            settle(call, null, routerError)
            throw routerError
        }
    }

    /** A provider stream as OpenAI chunks: the lane's adapter translates, and a chunk with content is the first token. */
    async function* chatItems(lane: Lane, events: AsyncIterable<SseEvent>, context: unknown): AsyncGenerator<Streamed<ChatCompletionChunk>, void, undefined> {
        for await (const event of wireOf(lane.provider, lane.model).chunks(events, context)) {
            if (event.kind !== "chunk") {
                yield event
                continue
            }
            const chunk = readChunk(event.chunk)
            if (chunk !== undefined) yield { kind: "item", item: chunk, token: hasToken(chunk), usage: readUsage(chunk.usage) }
        }
    }

    async function* streamCall<T>(call: Call, body: Record<string, unknown>, options: CallOptions<P>, items: (lane: Lane, events: AsyncIterable<SseEvent>, context: unknown) => AsyncGenerator<Streamed<T>, void, undefined>, native = false): AsyncGenerator<T, void, undefined> {
        let settled = false
        try {
            for (;;) {
                const pick = await next(call)
                begin(call, pick)
                const first = firstWaitMs(pick.lane, call)
                const scope = new AttemptScope(call, first)
                const started = Date.now()
                let firstToken = false
                let usage: Usage | undefined
                let info: RateLimitInfo | null = null
                // "pending" in the finally block means the consumer stopped reading: no catch ran and no success did.
                let outcome: "pending" | "failed" | "done" = "pending"
                try {
                    const { response, context } = await open(call, pick, scope, "stream", body, options, native)
                    info = readRateLimit(response.headers, Date.now())
                    if (response.body === null) throw new AttemptError("transient", "the provider answered no stream body")
                    const held: T[] = []
                    for await (const event of items(pick.lane, parseSse(response.body), context)) {
                        // The provider is at work (a ping, hidden thinking) with nothing for the caller yet: the idle timeout starts over.
                        if (event.kind === "alive") {
                            scope.arm(firstToken ? call.policy.timeoutMs : first)
                            continue
                        }
                        if (event.kind === "malformed") throw new AttemptError("stream", "the provider streamed an event that is not JSON")
                        if (event.kind === "error") throw failureOf(pick.lane, undefined, event.body, null, "the provider streamed an error")
                        if (event.usage !== undefined) usage = event.usage
                        scope.arm(firstToken ? call.policy.timeoutMs : first)
                        if (firstToken) {
                            yield event.item
                            continue
                        }
                        held.push(event.item)
                        if (event.token) {
                            firstToken = true
                            for (const early of held.splice(0)) yield early
                        }
                    }
                    for (const early of held.splice(0)) yield early
                    outcome = "done"
                    const routing = await succeed(call, pick, info, Date.now() - started, usage, { request: body })
                    settled = true
                    settle(call, routing, null)
                    return
                } catch (error) {
                    outcome = "failed"
                    const failure = scope.classify(error)
                    await fail(call, pick, failure, scope.secret, Date.now() - started, body)
                    if (failure.errorClass === "cancelled" || failure.errorClass === "deadline") throw call.stopped()
                    if (firstToken) {
                        throw call.error(failure.errorClass, `the stream failed after its first token: ${failure.message}`, { afterFirstToken: true, ...statusOf(failure) })
                    }
                    if (!mayGoOn(call, failure)) throw ended(call, failure)
                    await backoff(call, failure.errorClass)
                } finally {
                    scope.controller.abort()
                    scope.dispose()
                    if (outcome === "pending") {
                        const routing = await succeed(call, pick, info, Date.now() - started, usage, { request: body })
                        settled = true
                        settle(call, routing, null)
                    }
                    await state.release(pick.lane, pick.leases)
                }
            }
        } catch (error) {
            const routerError = toRouterError(call, error)
            settled = true
            settle(call, null, routerError)
            throw routerError
        } finally {
            if (!settled) settle(call, null, call.error("cancelled", "the consumer stopped reading"))
        }
    }

    const router: AiRouter<P> = {
        async chat(request, options = {}) {
            const body: Record<string, unknown> = { ...request }
            delete body.stream
            const { start } = prepare("chat", request.model, options, (policy) => chatNeed(request, false, policy))
            const { value, routing } = await unary(start(), "chat", body, options, (json, lane, context) => {
                const completion = readCompletion(wireOf(lane.provider, lane.model).chatResponse(json, context))
                if (completion === undefined) throw new AttemptError("transient", "the provider answered a completion without choices")
                return { value: completion, usage: completion.usage }
            })
            return { ...value, routing }
        },
        stream(request, options = {}) {
            const body: Record<string, unknown> = { ...request }
            delete body.stream
            const { requestId, start } = prepare("stream", request.model, options, (policy) => chatNeed(request, true, policy))
            return {
                requestId,
                [Symbol.asyncIterator]: () => streamCall(start(), body, options, chatItems),
            }
        },
        async messages(request, options = {}) {
            const native = nativeOptions(options)
            const { start } = prepare("chat", request.model, native, (policy) => messagesNeed(request, false, policy), true)
            const { value, routing } = await unary(
                start(),
                "chat",
                { ...request },
                native,
                (json) => {
                    if (json.type !== "message" || !Array.isArray(json.content)) throw new AttemptError("transient", "the provider answered a body that is not a message")
                    return { value: json, usage: nativeUsage(json.usage) }
                },
                true,
            )
            const usage = nativeUsage(value.usage)
            return { message: value, ...(usage === undefined ? {} : { usage }), routing }
        },
        messagesStream(request, options = {}) {
            const native = nativeOptions(options)
            const { requestId, start } = prepare("stream", request.model, native, (policy) => messagesNeed(request, true, policy), true)
            const items = (lane: Lane, events: AsyncIterable<SseEvent>): AsyncGenerator<Streamed<AnthropicStreamEvent>, void, undefined> => nativeItems(lane.provider, lane.model, events)
            return {
                requestId,
                [Symbol.asyncIterator]: () => streamCall(start(), { ...request }, native, items, true),
            }
        },
        async embeddings(request, options = {}) {
            if (request.dimensions !== undefined && (!Number.isInteger(request.dimensions) || request.dimensions < 1)) {
                throw new AiRouterError({ errorClass: "invalid_request", message: "dimensions must be a positive integer" })
            }
            const { start } = prepare("embeddings", request.model, options, (policy) => ({
                capabilities: ["embeddings", ...policy.require],
                promptTokens: estimateTokens(typeof request.input === "string" ? request.input : request.input.join("\n")),
                outputTokens: 0,
                // An embeddings call never changes model space: every lane serves the first lane's model identity.
                oneIdentity: true,
                dimensions: request.dimensions ?? null,
            }))
            const { value, routing } = await unary(start(), "embeddings", { ...request }, options, (json, lane, context) => {
                const embeddings = readEmbeddings(wireOf(lane.provider, lane.model).embeddingsResponse?.(json, context) ?? json)
                if (embeddings === undefined) throw new AttemptError("transient", "the provider answered embeddings without a list of vectors")
                if (lane.model.truncate !== undefined) {
                    // The vectors are cut to the asked length (else the model's), then scaled to unit length: a prefix of an MRL vector, renormalized.
                    const target = request.dimensions ?? lane.model.dimensions ?? 0
                    const cut = embeddings.data.map((entry) => ({ ...entry, embedding: truncateVector(entry.embedding, target) }))
                    return { value: { ...embeddings, data: cut }, usage: embeddings.usage }
                }
                const expected = lane.model.dimensions
                const wrong = expected === undefined ? undefined : embeddings.data.find((entry) => vectorLength(entry.embedding) !== expected)
                // A vector of another length is another space: never handed to a caller whose index holds the pinned one.
                if (wrong !== undefined) throw new AttemptError("transient", `the provider answered ${String(vectorLength(wrong.embedding))}-dimensional vectors, the model is declared at ${String(expected)}`)
                return { value: embeddings, usage: embeddings.usage }
            })
            return { ...value, routing }
        },
        catalog: () => view.catalog,
        availableModels: () => availableModels(view.config),
        health: () => state.health(),
        stats: () => state.stats(),
        on: (event, handler) => emitter.on(event, handler),
        reset: (target = {}) => state.reset(target),
    }
    return { router, swap, current: () => view.config }
}
