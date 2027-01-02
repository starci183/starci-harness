import { createServer } from "node:http"
import type { AddressInfo } from "node:net"

type Json = Record<string, unknown>

/** One scripted answer of the server: a status and a body, or the events of a stream. */
export type Answer = { readonly status?: number; readonly body: unknown } | { readonly events: readonly (Json | string)[] }

/** A server that speaks `/v1/responses` from a script and refuses tools on `/v1/chat/completions`, as the models that need this API do. */
export interface ResponsesServer {
    readonly baseUrl: string
    /** Each request, in order. */
    readonly seen: { readonly path: string; readonly authorization: string | undefined; readonly body: Json }[]
    close(): Promise<void>
}

/** The API's refusal of a call sent back under its item id without the reasoning that came with it. */
function orphan(body: Json): Answer | undefined {
    const input = Array.isArray(body.input) ? (body.input as Json[]) : []
    const at = input.findIndex((item) => item.type === "function_call" && typeof item.id === "string")
    if (at < 0 || input.slice(0, at).some((item) => item.type === "reasoning")) return undefined
    return { status: 400, body: { error: { message: `Item '${String(input[at]?.id)}' of type 'function_call' was provided without its required 'reasoning' item`, type: "invalid_request_error" } } }
}

export async function responsesServer(answers: readonly Answer[]): Promise<ResponsesServer> {
    const seen: ResponsesServer["seen"] = []
    const script = [...answers]
    const server = createServer((request, response) => {
        const chunks: Buffer[] = []
        request.on("data", (chunk: Buffer) => chunks.push(chunk))
        request.on("end", () => {
            const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Json
            seen.push({ path: request.url ?? "", authorization: request.headers.authorization, body })
            const answer = request.url === "/v1/responses" ? (orphan(body) ?? script.shift()) : { status: 400, body: { error: { message: "function tools conflict with reasoning_effort in Chat Completions", type: "invalid_request_error" } } }
            if (answer === undefined) throw new Error("the script has no more answers")
            if ("events" in answer) {
                response.writeHead(200, { "content-type": "text/event-stream" })
                for (const event of answer.events) response.write(typeof event === "string" ? event : `event: ${String(event.type)}\ndata: ${JSON.stringify(event)}\n\n`)
                response.end()
                return
            }
            response.writeHead(answer.status ?? 200, { "content-type": "application/json" })
            response.end(JSON.stringify(answer.body))
        })
    })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    return {
        baseUrl: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/v1`,
        seen,
        close: () => new Promise((resolve, reject) => server.close((error) => { if (error === undefined) resolve(); else reject(error) })),
    }
}

/** A Responses answer as the API writes it, unary or as the last event of a stream. */
export function answerOf(output: readonly Json[], extra: Json = {}): Json {
    return {
        id: "resp_1", object: "response", created_at: 1_798_000_000, status: "completed", error: null, incomplete_details: null, model: "gpt-tools-1", output,
        usage: { input_tokens: 100, input_tokens_details: { cached_tokens: 60, cache_write_tokens: 10 }, output_tokens: 20, output_tokens_details: { reasoning_tokens: 12 }, total_tokens: 120 },
        ...extra,
    }
}

/** The events that stream these output items: a text in two pieces, arguments in two pieces, then the last event. */
export function eventsOf(output: readonly Json[], extra: Json = {}): Json[] {
    const halves = (value: string): string[] => [value.slice(0, 3), value.slice(3)].filter((piece) => piece !== "")
    const events: Json[] = [{ type: "response.created", response: answerOf([], { status: "in_progress", usage: null }) }, { type: "response.in_progress", response: {} }]
    for (const [at, item] of output.entries()) {
        const place = { item_id: item.id, output_index: at }
        events.push({ type: "response.output_item.added", output_index: at, item: { ...item, ...(item.type === "function_call" ? { arguments: "" } : item.type === "message" ? { content: [] } : {}), status: "in_progress" } })
        if (item.type === "message") for (const [part, content] of (item.content as Json[]).entries()) {
            const refusal = content.type === "refusal"
            for (const delta of halves(String(refusal ? content.refusal : content.text))) events.push({ type: refusal ? "response.refusal.delta" : "response.output_text.delta", ...place, content_index: part, delta })
        }
        if (item.type === "reasoning") for (const [part, summary] of (item.summary as Json[]).entries()) for (const delta of halves(String(summary.text))) events.push({ type: "response.reasoning_summary_text.delta", ...place, summary_index: part, delta })
        if (item.type === "function_call") for (const delta of halves(String(item.arguments))) events.push({ type: "response.function_call_arguments.delta", ...place, delta })
        events.push({ type: "response.output_item.done", output_index: at, item })
    }
    const last = answerOf(output, extra)
    return [...events, { type: last.status === "incomplete" ? "response.incomplete" : "response.completed", response: last }]
}
