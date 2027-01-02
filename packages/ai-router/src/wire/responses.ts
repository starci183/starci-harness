import { isPlainRecord } from "@starci/common"
import { AttemptError } from "../attempt.ts"
import { withoutCacheControl } from "../cache.ts"
import { baseUrlOf } from "../providers.ts"
import type { ModelConfig, ProviderConfig } from "../types.ts"
import { digest, THINKING_MEMORY_LIMIT, ThinkingMemory } from "./thinking-memory.ts"
import { openAiWire } from "./wire.ts"
import type { Wire, WireEvent } from "./wire.ts"

/**
 * OpenAI's Responses API (`POST /v1/responses`) behind the chat-completions shape, for a model that declares
 * `api: "responses"`. Read at developers.openai.com/api on 2027-01-02: docs/guides/migrate-to-responses, reasoning,
 * function-calling and reference/resources/responses (create, streaming-events). docs/design.md, "The Responses
 * adapter", maps every field; what changes the answer and has no counterpart is refused (`refusals`), what only tunes it is dropped (seed, penalties, logit_bias, logprobs).
 */

/** The least `max_output_tokens` the API takes; a smaller cap is raised to it. */
const LEAST_OUTPUT_TOKENS = 16
/** How long an answer's items are kept after their last use; a loop that waits longer goes on without its reasoning. */
export const ANSWER_MEMORY_MS = 6 * 60 * 60 * 1000
/** Chat fields the API takes as they are, and its own fields a caller or a model's `params` may set. */
const PASSTHROUGH: readonly string[] = [
    "temperature", "top_p", "parallel_tool_calls", "metadata", "user", "service_tier", "safety_identifier",
    "prompt_cache_key", "prompt_cache_retention", "prompt_cache_options", "truncation", "max_tool_calls", "moderation",
]
const MESSAGE_GAP = "\n\n"

type Item = Record<string, unknown>

/** An answer that called tools: its output items as they came, and the text the caller was given of it. */
interface AnsweredTurn {
    readonly items: readonly Item[]
    readonly text: string
}

/**
 * The answers that called tools, kept in this process so that the next request of the tool loop sends their items back
 * whole: a caller that speaks chat completions has no field for the encrypted reasoning and the message phases. A turn
 * is found by whose call it was, where it went (base URL and model), the conversation before it
 * and every call it made, arguments included, so a request
 * finds only a turn it already holds.
 */
const answered = new ThinkingMemory<AnsweredTurn>(THINKING_MEMORY_LIMIT, ANSWER_MEMORY_MS)

/** What reading an answer needs of its request. */
class AnswerContext {
    /** The conversation the answer belongs to, its request included. */
    readonly origin: string
    /** The caller asked for JSON: progress notes must not be mixed into it. */
    readonly json: boolean

    constructor(origin: string, json: boolean) {
        this.origin = origin
        this.json = json
    }
}

function refuse(message: string): AttemptError {
    return new AttemptError("invalid_request", `openai responses: ${message}`)
}

function text(value: unknown): string {
    return typeof value === "string" ? value : ""
}

function records(value: unknown): Item[] {
    return Array.isArray(value) ? value.filter(isPlainRecord) : []
}

/** A chat content part as an input part; a part of the API's own (`input_file`) passes as it is. */
function inputPart(part: Item): Item {
    const mark = part.prompt_cache_breakpoint === undefined ? {} : { prompt_cache_breakpoint: part.prompt_cache_breakpoint }
    if (part.type === "text") return { type: "input_text", text: text(part.text), ...mark }
    if (part.type === "image_url") {
        const image = isPlainRecord(part.image_url) ? part.image_url : { url: part.image_url }
        if (typeof image.url !== "string") throw refuse("an image_url part has no url")
        return { type: "input_image", image_url: image.url, ...(typeof image.detail === "string" ? { detail: image.detail } : {}), ...mark }
    }
    if (part.type === "file" && isPlainRecord(part.file)) return { type: "input_file", ...part.file, ...mark }
    if (part.type === "input_audio" && isPlainRecord(part.input_audio)) return { type: "input_audio", audio_url: `data:audio/${text(part.input_audio.format)};base64,${text(part.input_audio.data)}`, ...mark }
    return part
}

/** Message content as the API takes it: a text stays a text, parts become input parts. */
function inputContent(content: unknown): string | Item[] {
    if (content === null || content === undefined) return ""
    if (typeof content === "string") return content
    if (!Array.isArray(content)) throw refuse("message content must be a string or a list of parts")
    const parts = records(content)
    const [only] = parts
    return parts.length === 1 && only?.type === "text" && only.prompt_cache_breakpoint === undefined ? text(only.text) : parts.map(inputPart)
}

/** The text of an assistant message, a refusal included. */
function assistantText(message: Item): string {
    const content = message.content
    if (typeof content === "string" && content !== "") return content
    const parts = records(content).map((part) => text(part.text) || text(part.refusal)).join("")
    return parts === "" ? text(message.refusal) : parts
}

function functionCall(call: unknown): Item {
    if (!isPlainRecord(call) || !isPlainRecord(call.function) || typeof call.id !== "string" || typeof call.function.name !== "string") throw refuse("a tool call needs an id and a function name")
    return { type: "function_call", call_id: call.id, name: call.function.name, arguments: text(call.function.arguments) || "{}" }
}

/** Arguments as the value they write: a caller that parsed and wrote them again sent the same call. */
function argumentsOf(call: Item): unknown {
    try {
        return JSON.parse(text(call.arguments))
    } catch {
        return text(call.arguments)
    }
}

function turnKey(origin: string, calls: readonly Item[]): string {
    return digest(origin, calls.map((call) => [call.call_id, call.name, argumentsOf(call)]))
}

/** A message that is not the assistant's, as an item. */
function givenItem(message: Item): Item {
    const role = message.role
    if (role === "system" || role === "developer" || role === "user") return { role, content: inputContent(message.content) }
    if (role !== "tool") throw refuse(`the message role ${String(role)} has no counterpart`)
    if (typeof message.tool_call_id !== "string") throw refuse("a tool message needs tool_call_id")
    return { type: "function_call_output", call_id: message.tool_call_id, output: inputContent(message.content) }
}

/**
 * The messages as items, and the digest of the conversation they make: an assistant message becomes the answer it once
 * was while that is remembered for this very conversation and unedited, else its text and its calls. The instructions
 * are left out of the digest: an app may write the time into them, and the API judges by itself what reasoning it
 * still takes after such a change.
 */
function conversation(messages: unknown, origin: string): { input: Item[]; origin: string } {
    if (!Array.isArray(messages)) throw refuse("messages must be a list")
    const input: Item[] = []
    let soFar = origin
    for (const message of messages as unknown[]) {
        if (!isPlainRecord(message)) throw refuse("every message must be an object")
        if (message.role !== "assistant") {
            const item = givenItem(message)
            input.push(item)
            if (item.role !== "system" && item.role !== "developer") soFar = digest(soFar, item)
            continue
        }
        const calls = Array.isArray(message.tool_calls) ? message.tool_calls.map(functionCall) : []
        const said = assistantText(message)
        const kept = calls.length === 0 ? undefined : answered.get(turnKey(soFar, calls))
        // A caller may leave the text beside its calls out; a text it changed is its own, and is sent as it wrote it.
        if (kept !== undefined && (said === "" || said === kept.text)) input.push(...kept.items)
        else input.push(...(said === "" ? [] : [{ role: "assistant", content: said }]), ...calls)
        soFar = digest(turnKey(soFar, calls), said)
    }
    return { input, origin: soFar }
}

/** Chat tools as the API's: a function loses its envelope, a hosted tool (`web_search`) passes as it is. */
function tools(list: unknown): unknown[] | undefined {
    if (!Array.isArray(list) || list.length === 0) return undefined
    return list.map((tool: unknown) => {
        if (!isPlainRecord(tool)) return tool
        if (tool.type === "custom") throw refuse("custom tools are not supported; declare a function")
        if (tool.type !== "function" || !isPlainRecord(tool.function)) return tool
        const fn = tool.function
        return {
            type: "function",
            name: fn.name,
            ...(typeof fn.description === "string" ? { description: fn.description } : {}),
            parameters: isPlainRecord(fn.parameters) ? fn.parameters : { type: "object", properties: {} },
            // Left out, this API tries strict mode and rewrites the schema; chat completions does not. Say which.
            strict: fn.strict === true,
        }
    })
}

function toolChoice(choice: unknown): unknown {
    if (!isPlainRecord(choice)) return choice
    if (choice.type === "allowed_tools" && isPlainRecord(choice.allowed_tools)) {
        return { type: "allowed_tools", mode: choice.allowed_tools.mode, tools: records(choice.allowed_tools.tools).map(toolChoice) }
    }
    return choice.type === "function" && isPlainRecord(choice.function) ? { type: "function", name: choice.function.name } : choice
}

/** `response_format` as `text.format`; undefined for plain text. */
function textFormat(format: unknown): Item | undefined {
    if (!isPlainRecord(format) || format.type === "text") return undefined
    if (format.type !== "json_schema") return format
    if (!isPlainRecord(format.json_schema)) throw refuse("a json_schema response_format needs json_schema")
    const { name, schema, description, strict } = format.json_schema
    return { type: "json_schema", name, schema, strict: strict === true, ...(typeof description === "string" ? { description } : {}) }
}

/** Where a turn came from: it is nobody else's, and its encrypted reasoning means nothing to another endpoint or model. */
function originOf(provider: ProviderConfig, model: ModelConfig, scope: string | undefined): string {
    return JSON.stringify([scope ?? null, baseUrlOf(provider), model.id])
}

/** True for a field that asks for something: not absent, not null, not an empty list. */
function asks(value: unknown): boolean {
    return value !== undefined && value !== null && !(Array.isArray(value) && value.length === 0)
}

/** Refuses what has no counterpart and would change the answer if it were left out. */
function refusals(body: Item): void {
    if (typeof body.n === "number" && body.n > 1) throw refuse("n above 1 is not supported")
    if (asks(body.stop)) throw refuse('stop is not supported; a model that should go without it declares omit: ["stop"]')
    if (asks(body.functions) || asks(body.function_call)) throw refuse("functions and function_call are not supported; send tools and tool_choice")
    if (asks(body.web_search_options)) throw refuse('web_search_options is not supported; send the tool { type: "web_search" }')
    if (asks(body.audio) || (Array.isArray(body.modalities) && body.modalities.some((kind) => kind !== "text"))) throw refuse("only text answers are supported")
}

/** Builds the Responses body of an OpenAI chat request. */
export function toResponsesRequest(chat: Record<string, unknown>, model: ModelConfig, stream: boolean, provider: ProviderConfig, scope?: string): Record<string, unknown> {
    return translated(chat, model, stream, provider, scope).body
}

/** The body, and the conversation its answer will belong to. */
function translated(chat: Record<string, unknown>, model: ModelConfig, stream: boolean, provider: ProviderConfig, scope: string | undefined): { body: Record<string, unknown>; origin: string } {
    const body = withoutCacheControl(chat)
    refusals(body)
    const { input, origin } = conversation(body.messages, originOf(provider, model, scope))
    // OpenAI answers with the encrypted reasoning anyway; a compatible server may want to be asked.
    const out: Record<string, unknown> = { model: model.id, input, ...(body.store === true ? { store: true } : { store: false, include: ["reasoning.encrypted_content"] }) }
    for (const field of PASSTHROUGH) if (body[field] !== undefined) out[field] = body[field]
    const cap = [body.max_completion_tokens, body.max_tokens].find((value) => typeof value === "number")
    if (cap !== undefined) out.max_output_tokens = Math.max(LEAST_OUTPUT_TOKENS, cap)
    const reasoning = { ...(isPlainRecord(body.reasoning) ? body.reasoning : {}), ...(typeof body.reasoning_effort === "string" ? { effort: body.reasoning_effort } : {}) }
    if (Object.keys(reasoning).length > 0) out.reasoning = reasoning
    const format = textFormat(body.response_format)
    const shape = { ...(isPlainRecord(body.text) ? body.text : {}), ...(format === undefined ? {} : { format }), ...(typeof body.verbosity === "string" ? { verbosity: body.verbosity } : {}) }
    if (Object.keys(shape).length > 0) out.text = shape
    const mapped = tools(body.tools)
    if (mapped !== undefined) out.tools = mapped
    if (body.tool_choice !== undefined && body.tool_choice !== null) out.tool_choice = toolChoice(body.tool_choice)
    if (stream) out.stream = true
    return { body: out, origin }
}

/** Responses usage as chat usage; the details (cached, cache-write and reasoning tokens) carry the same names in both. */
export function responsesUsage(usage: unknown): Record<string, unknown> | undefined {
    if (!isPlainRecord(usage) || typeof usage.input_tokens !== "number") return undefined
    const completion = typeof usage.output_tokens === "number" ? usage.output_tokens : 0
    return {
        prompt_tokens: usage.input_tokens,
        completion_tokens: completion,
        total_tokens: typeof usage.total_tokens === "number" ? usage.total_tokens : usage.input_tokens + completion,
        ...(isPlainRecord(usage.input_tokens_details) ? { prompt_tokens_details: usage.input_tokens_details } : {}),
        ...(isPlainRecord(usage.output_tokens_details) ? { completion_tokens_details: usage.output_tokens_details } : {}),
    }
}

/** Why the answer ended, as chat says it; an answer that was cut is `length`, also in the middle of a call. */
function finishReason(response: Item, calls: number): string {
    if (response.status === "incomplete") return isPlainRecord(response.incomplete_details) && response.incomplete_details.reason === "content_filter" ? "content_filter" : "length"
    return calls > 0 ? "tool_calls" : "stop"
}

function partsOf(item: Item, type: string, field: string): string {
    return records(item.content)
        .filter((part) => part.type === type)
        .map((part) => text(part[field]))
        .join("")
}

/** A progress note goes beside an answer that must be JSON, as reasoning does, never into it. */
function isAside(item: Item, context: unknown): boolean {
    return item.phase === "commentary" && context instanceof AnswerContext && context.json
}

function joined(pieces: readonly string[]): string {
    return pieces.filter((piece) => piece !== "").join(MESSAGE_GAP)
}

/** The text the caller is given of an answer. */
function contentOf(items: readonly Item[], context: unknown): string {
    return joined(items.filter((item) => item.type === "message" && !isAside(item, context)).map((item) => partsOf(item, "output_text", "text")))
}

/** Remembers a whole answer that called tools. */
function remember(context: unknown, response: Item, items: readonly Item[]): void {
    const calls = items.filter((item) => item.type === "function_call")
    if (!(context instanceof AnswerContext) || calls.length === 0 || response.status !== "completed") return
    answered.set(turnKey(context.origin, calls), { items, text: contentOf(items, context) })
}

/** A Responses answer as an OpenAI `chat.completion`; one without output is given back as it is, for the router to refuse. */
export function fromResponse(json: Record<string, unknown>, context?: unknown): Record<string, unknown> {
    if (!Array.isArray(json.output) || (json.status !== "completed" && json.status !== "incomplete")) return json
    const items = records(json.output)
    remember(context, json, items)
    const content = contentOf(items, context)
    const calls = items
        .filter((item) => item.type === "function_call")
        .map((item) => ({ id: text(item.call_id), type: "function", function: { name: text(item.name), arguments: text(item.arguments) } }))
    const asides = items.flatMap((item) => {
        if (item.type === "reasoning") return records(item.summary).map((part) => text(part.text))
        return item.type === "message" && isAside(item, context) ? [partsOf(item, "output_text", "text")] : []
    })
    const reasoning = joined(asides)
    const refusal = joined(items.map((item) => (item.type === "message" ? partsOf(item, "refusal", "refusal") : "")))
    const usage = responsesUsage(json.usage)
    return {
        id: text(json.id),
        object: "chat.completion",
        created: typeof json.created_at === "number" ? json.created_at : Math.floor(Date.now() / 1000),
        model: text(json.model),
        choices: [
            {
                index: 0,
                message: {
                    role: "assistant",
                    content: content === "" && (calls.length > 0 || refusal !== "") ? null : content,
                    ...(reasoning === "" ? {} : { reasoning_content: reasoning }),
                    ...(calls.length > 0 ? { tool_calls: calls } : {}),
                    ...(refusal === "" ? {} : { refusal }),
                },
                finish_reason: finishReason(json, calls.length),
            },
        ],
        ...(usage === undefined ? {} : { usage }),
    }
}

/** One delta field of a stream: pieces of one source follow each other, a new source starts after a gap. */
class Lane {
    #source: string | undefined

    next(source: string, piece: string): string {
        const gap = this.#source !== undefined && this.#source !== source ? MESSAGE_GAP : ""
        this.#source = source
        return gap + piece
    }
}

/** What a stream has said so far: its items by place, its calls in order, and where each delta field stands. */
class StreamedAnswer {
    readonly #items = new Map<number, Item>()
    readonly #done = new Set<number>()
    readonly #calls = new Map<number, { readonly index: number; sent: string }>()
    readonly #lanes = { content: new Lane(), reasoning_content: new Lane(), refusal: new Lane() }

    get calls(): number {
        return this.#calls.size
    }

    /** The finished items in order. */
    get items(): Item[] {
        return [...this.#items.entries()].filter(([at]) => this.#done.has(at)).sort(([a], [b]) => a - b).map(([, item]) => item)
    }

    added(at: number, item: Item): Item | undefined {
        this.#items.set(at, item)
        if (item.type !== "function_call") return undefined
        const call = { index: this.#calls.size, sent: text(item.arguments) }
        this.#calls.set(at, call)
        return { tool_calls: [{ index: call.index, id: item.call_id, type: "function", function: { name: item.name, arguments: call.sent } }] }
    }

    argument(at: number, piece: string): Item | undefined {
        const call = this.#calls.get(at)
        if (call === undefined || piece === "") return undefined
        call.sent += piece
        return { tool_calls: [{ index: call.index, function: { arguments: piece } }] }
    }

    /** The end of an item: it is kept whole, and what its deltas left out is said now. */
    finished(at: number, item: Item): Item | undefined {
        const opened = this.#items.has(at) ? undefined : this.added(at, item)
        this.#items.set(at, item)
        this.#done.add(at)
        if (opened !== undefined) return opened
        const whole = text(item.arguments)
        const sent = this.#calls.get(at)?.sent
        return sent !== undefined && whole.startsWith(sent) ? this.argument(at, whole.slice(sent.length)) : undefined
    }

    said(field: "content" | "reasoning_content" | "refusal", source: string, piece: string): Item | undefined {
        return piece === "" ? undefined : { [field]: this.#lanes[field].next(source, piece) }
    }

    /** The field a message's text goes to. */
    fieldOf(at: number, context: unknown): "content" | "reasoning_content" {
        return isAside(this.#items.get(at) ?? {}, context) ? "reasoning_content" : "content"
    }
}

/** The delta one event brings the caller, or undefined when it brings none. */
function deltaOf(data: Item, answer: StreamedAnswer, context: unknown): Item | undefined {
    const at = typeof data.output_index === "number" ? data.output_index : 0
    const piece = text(data.delta)
    switch (data.type) {
        case "response.output_item.added":
            return isPlainRecord(data.item) ? answer.added(at, data.item) : undefined
        case "response.output_item.done":
            return isPlainRecord(data.item) ? answer.finished(at, data.item) : undefined
        case "response.output_text.delta":
            return answer.said(answer.fieldOf(at, context), String(at), piece)
        case "response.refusal.delta":
            return answer.said("refusal", String(at), piece)
        case "response.reasoning_summary_text.delta":
            return answer.said("reasoning_content", `${String(at)}.${String(data.summary_index)}`, piece)
        case "response.function_call_arguments.delta":
            return answer.argument(at, piece)
        default:
            // Lifecycle events, hosted tools and types OpenAI adds later carry nothing a chat caller can read.
            return undefined
    }
}

/** The Responses API behind the OpenAI chat shape: the same key and embeddings, `/responses`, and its typed events as chunks. */
export const responsesWire: Wire = {
    ...openAiWire,
    chat: (chat, model, stream, provider, scope) => {
        const { body, origin } = translated(chat, model, stream, provider, scope)
        return { path: "/responses", body, context: new AnswerContext(origin, textFormat(chat.response_format) !== undefined) }
    },
    chatResponse: fromResponse,
    async *chunks(events, context) {
        let head = { id: "", object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model: "" }
        const answer = new StreamedAnswer()
        const chunk = (delta: Item, finish: string | null = null): WireEvent => ({ kind: "chunk", chunk: { ...head, choices: [{ index: 0, delta, finish_reason: finish }] } })
        for await (const event of events) {
            let data: unknown
            try {
                data = JSON.parse(event.data)
            } catch {
                yield { kind: "malformed" }
                continue
            }
            if (!isPlainRecord(data)) continue
            const response = isPlainRecord(data.response) ? data.response : {}
            if (data.type === "error") {
                // The documented event is flat; a compatible server may nest it as an error body does.
                yield { kind: "error", body: { error: isPlainRecord(data.error) ? data.error : { code: data.code, message: data.message, param: data.param } } }
                return
            }
            if (data.type === "response.failed") {
                yield { kind: "error", body: { error: isPlainRecord(response.error) ? response.error : { code: "server_error", message: "the response failed" } } }
                return
            }
            if (data.type === "response.created") {
                head = { ...head, id: text(response.id), model: text(response.model), ...(typeof response.created_at === "number" ? { created: response.created_at } : {}) }
                yield chunk({ role: "assistant", content: "" })
            } else if (data.type === "response.completed" || data.type === "response.incomplete") {
                remember(context, response, answer.items)
                yield chunk({}, finishReason(response, answer.calls))
                const usage = responsesUsage(response.usage)
                if (usage !== undefined) yield { kind: "chunk", chunk: { ...head, choices: [], usage } }
                return
            } else {
                const delta = deltaOf(data, answer, context)
                yield delta === undefined ? { kind: "alive" } : chunk(delta)
            }
        }
        // A stream that ends before its last event was cut: the attempt failed.
        yield { kind: "error", body: { error: { code: "server_error", message: "the stream ended before response.completed" } } }
    },
}
