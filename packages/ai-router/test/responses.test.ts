import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { describe, test } from "node:test"
import type { TestContext } from "node:test"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { validateConfig } from "../src/config.ts"
import { AiRouterError } from "../src/errors.ts"
import { createRouter } from "../src/router.ts"
import type { AiRouter, ChatCompletionChunk, ChatCompletionRequest, ChatMessage, ModelConfig, ProviderConfig } from "../src/types.ts"
import { parseGatewayConfig } from "../src/gateway/config-file.ts"
import { ANSWER_MEMORY_MS, toResponsesRequest } from "../src/wire/responses.ts"
import { ThinkingMemory } from "../src/wire/thinking-memory.ts"
import { drain } from "./helpers.ts"
import { chatBody, events as eventData, harness, http } from "./fixtures/gateway-helpers.ts"
import { answerOf, eventsOf, responsesServer } from "./fixtures/responses-server.ts"
import type { Answer, ResponsesServer } from "./fixtures/responses-server.ts"

type Json = Record<string, unknown>

const model: ModelConfig = { id: "gpt-tools-1", aliases: ["tools"], api: "responses" }
const openai = (baseUrl: string, models: readonly ModelConfig[] = [model]): ProviderConfig => ({ id: "openai", kind: "openai", baseUrl, keys: [{ alias: "k1", resolve: () => "sk-test" }], models })

async function serve(t: TestContext, answers: readonly Answer[], models?: readonly ModelConfig[]): Promise<{ server: ResponsesServer; router: AiRouter }> {
    const server = await responsesServer(answers)
    t.after(() => server.close())
    return { server, router: createRouter({ providers: [openai(server.baseUrl, models)], resilience: { backoff: { baseMs: 1, maxMs: 2 } } }) }
}

const schema = { type: "object", properties: { city: { type: "string" } }, required: ["city"] }
const weather = { type: "function", function: { name: "weather", description: "The weather of a city.", parameters: schema } }
const question: ChatMessage = { role: "user", content: "Weather in Hue, then book." }
const ask: ChatCompletionRequest = { model: "tools", messages: [{ role: "system", content: "Be brief." }, question], tools: [weather], reasoning_effort: "low" }

const reasoning = (at: number, ...notes: string[]): Json => ({ id: `rs_${String(at)}`, type: "reasoning", encrypted_content: `sealed-${String(at)}`, summary: notes.map((text) => ({ type: "summary_text", text })) })
const message = (text: string, phase?: string): Json => ({ id: `msg_${text.slice(0, 3)}`, type: "message", role: "assistant", status: "completed", ...(phase === undefined ? {} : { phase }), content: [{ type: "output_text", text, annotations: [], logprobs: [] }] })
const call = (id: string, name: string, args: string): Json => ({ id: `fc_${id}`, type: "function_call", call_id: id, name, arguments: args, status: "completed" })

const built = (body: Json, of: ModelConfig = model): Json => toResponsesRequest({ messages: [question], ...body }, of, false, openai("https://api.openai.com/v1"))

/** What a chat client puts together from a stream: the message it would have been answered without one. */
function assembled(chunks: readonly ChatCompletionChunk[]): { message: Json; finish: string | null; usage: unknown } {
    const out: Json = { role: "assistant" }
    const calls: { id: unknown; type: string; function: { name: unknown; arguments: string } }[] = []
    let finish: string | null = null
    for (const { delta, finish_reason } of chunks.flatMap((chunk) => chunk.choices)) {
        for (const field of ["content", "reasoning_content", "refusal"]) if (typeof delta[field] === "string" && delta[field] !== "") out[field] = `${typeof out[field] === "string" ? out[field] : ""}${delta[field]}`
        for (const piece of delta.tool_calls ?? []) {
            const known = (calls[piece.index] ??= { id: piece.id, type: "function", function: { name: piece.function?.name, arguments: "" } })
            known.function.arguments += piece.function?.arguments ?? ""
        }
        finish = finish_reason ?? finish
    }
    return { message: { ...out, ...(calls.length > 0 ? { tool_calls: calls } : {}) }, finish, usage: chunks.at(-1)?.usage }
}

describe("a model that declares api: responses", () => {
    test("its tools go to /v1/responses; a model that does not still goes to chat completions", async (t) => {
        const { server, router } = await serve(t, [{ body: answerOf([message("Hi.")]) }], [model, { id: "gpt-plain" }])
        await router.chat(ask)
        assert.equal(server.seen[0]?.path, "/v1/responses")
        assert.equal(server.seen[0].authorization, "Bearer sk-test")
        await assert.rejects(router.chat({ ...ask, model: "gpt-plain" }), (error) => error instanceof AiRouterError && error.errorClass === "invalid_request")
        assert.equal(server.seen[1]?.path, "/v1/chat/completions")
    })

    test("only an OpenAI endpoint may declare it", () => {
        const pool = (kind: "groq" | "anthropic" | "openai-compatible"): { providers: ProviderConfig[] } => ({ providers: [{ ...openai("https://x.test/v1"), kind }] })
        assert.throws(() => { validateConfig(pool("groq")) }, /has no Responses API/)
        assert.throws(() => { validateConfig(pool("anthropic")) }, /has no Responses API/)
        assert.doesNotThrow(() => { validateConfig(pool("openai-compatible")) })
        assert.throws(() => { validateConfig({ providers: [openai("https://x.test/v1", [{ id: "m", api: "Responses" as "responses" }])] }) }, /must be one of chat, responses/)
    })
})

describe("through the gateway", () => {
    test("the config file takes the flag", () => {
        const file = (api: string): unknown => ({ providers: [{ id: "openai", kind: "openai", keys: [{ alias: "k", env: "OPENAI_API_KEY" }], models: [{ id: "gpt-tools-1", api }] }] })
        assert.deepEqual(parseGatewayConfig(file("responses")).pool.providers[0]?.models[0], { id: "gpt-tools-1", api: "responses" })
        assert.throws(() => parseGatewayConfig(file("assistants")), /must be one of chat, responses/)
    })

    test("a chat client is answered in its own shape, whole and streamed", async (t) => {
        const output = [call("call_g", "weather", '{"city":"Hue"}')]
        const server = await responsesServer([{ body: answerOf(output) }, { events: eventsOf(output) }])
        t.after(() => server.close())
        const gateway = await harness({}, () => ({ providers: [openai(server.baseUrl)] }))
        t.after(() => gateway.close())
        const key = await gateway.key({ models: ["tools"] })
        const whole = await http(gateway.url, "/v1/chat/completions", { key, body: chatBody("tools", { tools: [weather] }) })
        assert.equal(whole.status, 200)
        const streamed = await http(gateway.url, "/v1/chat/completions", { key, body: chatBody("tools", { tools: [weather], stream: true, stream_options: { include_usage: true } }) })
        const data = eventData(streamed.text)
        assert.equal(data.at(-1), "[DONE]")
        const read = assembled(data.slice(0, -1).map((piece) => JSON.parse(piece) as ChatCompletionChunk))
        const choice = (JSON.parse(whole.text) as { choices: { message: Json; finish_reason: string }[] }).choices[0]
        assert.deepEqual(read.message.tool_calls, [{ id: "call_g", type: "function", function: { name: "weather", arguments: '{"city":"Hue"}' } }])
        assert.deepEqual(choice?.message.tool_calls, read.message.tool_calls)
        assert.deepEqual([choice.finish_reason, read.finish], ["tool_calls", "tool_calls"])
        assert.equal((read.usage as Json).prompt_tokens, 100)
        assert.deepEqual(server.seen.map((request) => request.path), ["/v1/responses", "/v1/responses"])
    })
})

describe("the request", () => {
    test("messages become items in their order, system among them, and nothing is stored", () => {
        const body = built({
            messages: [
                { role: "system", content: "Be brief.", cache_control: { type: "ephemeral" } },
                { role: "developer", content: [{ type: "text", text: "a" }, { type: "text", text: "b" }] },
                { role: "user", name: "an", content: [{ type: "text", text: "Look" }, { type: "image_url", image_url: { url: "data:image/png;base64,AA", detail: "low" } }, { type: "file", file: { file_id: "file_1" } }] },
                { role: "assistant", content: "Seen." },
                { role: "assistant", content: null, refusal: "No." },
                { role: "user", content: "Go on" },
            ],
        })
        assert.deepEqual(body, {
            model: "gpt-tools-1",
            store: false,
            include: ["reasoning.encrypted_content"],
            input: [
                { role: "system", content: "Be brief." },
                { role: "developer", content: [{ type: "input_text", text: "a" }, { type: "input_text", text: "b" }] },
                { role: "user", content: [{ type: "input_text", text: "Look" }, { type: "input_image", image_url: "data:image/png;base64,AA", detail: "low" }, { type: "input_file", file_id: "file_1" }] },
                { role: "assistant", content: "Seen." },
                { role: "assistant", content: "No." },
                { role: "user", content: "Go on" },
            ],
        })
    })

    test("sound becomes a data URL, and a part keeps its cache breakpoint", () => {
        const mark = { prompt_cache_breakpoint: { mode: "explicit" } }
        const input = built({ messages: [{ role: "user", content: [{ type: "text", text: "Hear", ...mark }, { type: "input_audio", input_audio: { data: "AA", format: "wav" } }] }] }).input
        assert.deepEqual(input, [{ role: "user", content: [{ type: "input_text", text: "Hear", ...mark }, { type: "input_audio", audio_url: "data:audio/wav;base64,AA" }] }])
    })

    test("a tool loop this process never saw is rebuilt from what the caller holds", () => {
        const input = built({
            messages: [
                question,
                { role: "assistant", content: "One moment.", tool_calls: [{ id: "call_new", type: "function", function: { name: "weather", arguments: '{"city":"Hue"}' } }] },
                { role: "tool", tool_call_id: "call_new", content: [{ type: "text", text: "31C" }] },
            ],
        }).input
        assert.deepEqual(input, [
            question,
            { role: "assistant", content: "One moment." },
            { type: "function_call", call_id: "call_new", name: "weather", arguments: '{"city":"Hue"}' },
            { type: "function_call_output", call_id: "call_new", output: "31C" },
        ])
    })

    test("tools lose their envelope and say their strictness; a choice names its tool", () => {
        const body = built({ tools: [weather, { type: "function", function: { name: "now", strict: true } }, { type: "web_search" }], tool_choice: { type: "function", function: { name: "weather" } }, parallel_tool_calls: false })
        assert.deepEqual(body.tools, [
            { type: "function", name: "weather", description: "The weather of a city.", parameters: schema, strict: false },
            { type: "function", name: "now", parameters: { type: "object", properties: {} }, strict: true },
            { type: "web_search" },
        ])
        assert.deepEqual(body.tool_choice, { type: "function", name: "weather" })
        assert.equal(body.parallel_tool_calls, false)
        for (const choice of ["auto", "none", "required"]) assert.equal(built({ tools: [weather], tool_choice: choice }).tool_choice, choice)
        assert.deepEqual(built({ tools: [weather], tool_choice: { type: "allowed_tools", allowed_tools: { mode: "auto", tools: [{ type: "function", function: { name: "weather" } }] } } }).tool_choice, { type: "allowed_tools", mode: "auto", tools: [{ type: "function", name: "weather" }] })
    })

    test("the JSON schema, the token cap and the effort move to their new places", () => {
        const format = { type: "json_schema", json_schema: { name: "city", schema, strict: true } }
        const body = built({ response_format: format, verbosity: "low", max_tokens: 900, reasoning_effort: "high", reasoning: { summary: "auto" }, temperature: 1, user: "u1", seed: 4, logprobs: true, stream_options: { include_usage: true } })
        assert.deepEqual(body.text, { format: { type: "json_schema", name: "city", schema, strict: true }, verbosity: "low" })
        assert.deepEqual(body.reasoning, { summary: "auto", effort: "high" })
        assert.equal(body.max_output_tokens, 900)
        assert.equal(body.temperature, 1)
        assert.equal(body.user, "u1")
        for (const gone of ["response_format", "max_tokens", "reasoning_effort", "verbosity", "seed", "logprobs", "stream_options", "stream"]) assert.ok(!(gone in body), gone)
        assert.equal(built({ max_completion_tokens: 50, max_tokens: 900 }).max_output_tokens, 50)
        assert.equal(built({ max_tokens: 1 }).max_output_tokens, 16)
        assert.deepEqual(built({ response_format: { type: "json_object" } }).text, { format: { type: "json_object" } })
        assert.equal(built({ response_format: { type: "text" } }).text, undefined)
        assert.equal(built({ store: true }).store, true)
        assert.deepEqual(built({ text: { verbosity: "high" }, moderation: { model: "m" } }).text, { verbosity: "high" })
        assert.deepEqual(built({ moderation: { model: "m" } }).moderation, { model: "m" })
    })

    test("what would change the answer and has no counterpart is refused, not left out", () => {
        const refused: [Json, RegExp][] = [
            [{ n: 2 }, /n above 1/],
            [{ stop: ["\n"] }, /omit: \["stop"\]/],
            [{ functions: [{ name: "f" }] }, /send tools/],
            [{ web_search_options: {} }, /web_search_options/],
            [{ modalities: ["text", "audio"] }, /only text answers/],
            [{ tools: [{ type: "custom", custom: { name: "sql" } }] }, /custom tools/],
            [{ messages: [{ role: "tool", content: "x" }] }, /tool_call_id/],
            [{ messages: [{ role: "critic", content: "x" }] }, /role critic/],
            [{ messages: [{ role: "user", content: [{ type: "image_url" }] }] }, /no url/],
            [{ messages: "hi" }, /must be a list/],
            [{ response_format: { type: "json_schema" } }, /needs json_schema/],
        ]
        for (const [body, said] of refused) assert.throws(() => built(body), said)
        assert.doesNotThrow(() => built({ n: 1, stop: [], functions: [], function_call: null, modalities: ["text"] }))
    })
})

/** One output, answered whole and streamed, must read the same to a chat caller. */
async function both(t: TestContext, output: readonly Json[], extra: Json = {}, request: ChatCompletionRequest = ask): Promise<{ message: Json; finish: string | null; usage: unknown }> {
    const { server, router } = await serve(t, [{ body: answerOf(output, extra) }, { events: eventsOf(output, extra) }])
    const whole = await router.chat(request)
    const chunks = await drain(router.stream(request))
    const streamed = assembled(chunks)
    const choice = whole.choices[0]
    assert.ok(choice !== undefined)
    const said = Object.fromEntries(Object.entries(choice.message).filter(([, value]) => value !== null))
    assert.deepEqual(streamed.message, said)
    assert.equal(streamed.finish, choice.finish_reason)
    assert.deepEqual(streamed.usage, whole.usage)
    assert.equal(server.seen[1]?.body.stream, true)
    assert.equal(chunks[0]?.choices[0]?.delta.role, "assistant")
    assert.deepEqual([...new Set(chunks.map((chunk) => `${chunk.id} ${chunk.model} ${String(chunk.created)}`))], ["resp_1 gpt-tools-1 1798000000"])
    return { message: choice.message as unknown as Json, finish: choice.finish_reason, usage: whole.usage }
}

describe("the answer, whole and streamed", () => {
    test("text, with its usage: cached, cache-write and reasoning tokens", async (t) => {
        const answer = await both(t, [reasoning(1), message("31C in Hue.")])
        assert.deepEqual(answer.message, { role: "assistant", content: "31C in Hue." })
        assert.equal(answer.finish, "stop")
        assert.deepEqual(answer.usage, { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120, prompt_tokens_details: { cached_tokens: 60, cache_write_tokens: 10 }, completion_tokens_details: { reasoning_tokens: 12 } })
    })

    test("two calls beside a progress note, and the reasoning summary when one was asked for", async (t) => {
        const answer = await both(t, [reasoning(1, "Two things.", "Weather first."), message("One moment.", "commentary"), call("call_a", "weather", '{"city":"Hue"}'), call("call_b", "book", '{"day":2}')])
        assert.deepEqual(answer.message, {
            role: "assistant",
            content: "One moment.",
            reasoning_content: "Two things.\n\nWeather first.",
            tool_calls: [
                { id: "call_a", type: "function", function: { name: "weather", arguments: '{"city":"Hue"}' } },
                { id: "call_b", type: "function", function: { name: "book", arguments: '{"day":2}' } },
            ],
        })
        assert.equal(answer.finish, "tool_calls")
    })

    test("calls alone have no content", async (t) => {
        assert.equal((await both(t, [call("call_c", "weather", '{"city":"Hue"}')])).message.content, null)
    })

    test("two messages are two paragraphs; where JSON was asked for, a progress note stays out of it", async (t) => {
        const output = [message("Looking.", "commentary"), message('{"city":"Hue"}', "final_answer")]
        assert.equal((await both(t, output)).message.content, 'Looking.\n\n{"city":"Hue"}')
        const asked = await both(t, output, {}, { ...ask, response_format: { type: "json_schema", json_schema: { name: "city", schema } } })
        assert.deepEqual(asked.message, { role: "assistant", content: '{"city":"Hue"}', reasoning_content: "Looking." })
    })

    test("a JSON answer with no tool in the request: the schema and the effort go along, and the content parses", async (t) => {
        const request: ChatCompletionRequest = { model: "tools", messages: ask.messages, reasoning_effort: "low", response_format: { type: "json_schema", json_schema: { name: "city", schema, strict: true } } }
        const output = [reasoning(1), message('{"city":"Hue"}', "final_answer")]
        const answer = await both(t, output, {}, request)
        assert.deepEqual(answer.message, { role: "assistant", content: '{"city":"Hue"}' })
        assert.equal(answer.finish, "stop")
        const { server, router } = await serve(t, [{ body: answerOf(output) }, { events: eventsOf(output) }])
        await router.chat(request)
        await drain(router.stream(request))
        for (const { path, body } of server.seen) {
            assert.equal(path, "/v1/responses")
            assert.deepEqual(body.text, { format: { type: "json_schema", name: "city", schema, strict: true } })
            assert.deepEqual(body.reasoning, { effort: "low" })
            assert.ok(!("tools" in body) && !("tool_choice" in body) && !("response_format" in body))
        }
    })

    test("a refusal is a refusal", async (t) => {
        const answer = await both(t, [{ id: "msg_r", type: "message", role: "assistant", content: [{ type: "refusal", refusal: "I cannot." }] }])
        assert.deepEqual(answer.message, { role: "assistant", content: null, refusal: "I cannot." })
    })

    test("an answer that was cut ends as length, one that was filtered as content_filter", async (t) => {
        assert.equal((await both(t, [message("31C in")], { status: "incomplete", incomplete_details: { reason: "max_output_tokens" } })).finish, "length")
        assert.equal((await both(t, [message("31C in")], { status: "incomplete", incomplete_details: { reason: "content_filter" } })).finish, "content_filter")
    })

    test("arguments that came only with the end of their item are still said", async (t) => {
        const item = call("call_d", "weather", '{"city":"Hue"}')
        const { router } = await serve(t, [{ events: eventsOf([item]).filter((event) => event.type !== "response.function_call_arguments.delta") }, { events: eventsOf([item]).filter((event) => event.type !== "response.function_call_arguments.delta" && event.type !== "response.output_item.added") }])
        for (let round = 0; round < 2; round++) assert.deepEqual(assembled(await drain(router.stream(ask))).message.tool_calls, [{ id: "call_d", type: "function", function: { name: "weather", arguments: '{"city":"Hue"}' } }])
    })
})

describe("a tool loop keeps its reasoning", () => {
    const first = [reasoning(1), message("One moment.", "commentary"), call("call_1", "weather", '{"city":"Hue"}')]
    const second = [reasoning(2), call("call_2", "book", '{"day":2}')]
    const turn = (said: string | null, id: string, name: string, args: string): ChatMessage => ({ role: "assistant", content: said, tool_calls: [{ id, type: "function", function: { name, arguments: args } }] })
    const result = (id: string, content: string): ChatMessage => ({ role: "tool", tool_call_id: id, content })

    for (const streamed of [false, true]) {
        test(`two rounds in a row send every item back whole, ${streamed ? "streamed" : "unary"}`, async (t) => {
            const answers = [first, second, [message("Booked.", "final_answer")]].map((output): Answer => (streamed ? { events: eventsOf(output) } : { body: answerOf(output) }))
            const { server, router } = await serve(t, answers)
            const send = async (messages: readonly ChatMessage[]): Promise<unknown> => (streamed ? assembled(await drain(router.stream({ ...ask, messages }))).message.content : (await router.chat({ ...ask, messages })).choices[0]?.message.content)
            await send(ask.messages)
            // The caller wrote the arguments again with other spaces: the same call.
            const afterOne = [...ask.messages, turn("One moment.", "call_1", "weather", '{ "city": "Hue" }'), result("call_1", "31C")]
            await send(afterOne)
            assert.deepEqual(server.seen[1]?.body.input, [...ask.messages, ...first, { type: "function_call_output", call_id: "call_1", output: "31C" }])
            assert.equal(await send([...afterOne, turn(null, "call_2", "book", '{"day":2}'), result("call_2", "ok")]), "Booked.")
            assert.deepEqual(server.seen[2]?.body.input, [...ask.messages, ...first, { type: "function_call_output", call_id: "call_1", output: "31C" }, ...second, { type: "function_call_output", call_id: "call_2", output: "ok" }])
        })
    }

    const afterFirst = [...ask.messages, turn("One moment.", "call_1", "weather", '{"city":"Hue"}'), result("call_1", "31C")]
    const withReasoning = [...ask.messages, ...first, { type: "function_call_output", call_id: "call_1", output: "31C" }]
    const without = [...ask.messages, { role: "assistant", content: "One moment." }, { type: "function_call", call_id: "call_1", name: "weather", arguments: '{"city":"Hue"}' }, { type: "function_call_output", call_id: "call_1", output: "31C" }]

    for (const stream of [false, true]) {
        test(`one virtual key never receives the reasoning of another, ${stream ? "streamed" : "unary"}`, async (t) => {
            const reply = (output: readonly Json[]): Answer => (stream ? { events: eventsOf(output) } : { body: answerOf(output) })
            const server = await responsesServer([reply(first), reply([message("Hi.")]), reply([message("Hi.")])])
            t.after(() => server.close())
            const gateway = await harness({}, () => ({ providers: [openai(server.baseUrl)] }))
            t.after(() => gateway.close())
            const mine = await gateway.key({ label: "mine", models: ["tools"] })
            const other = await gateway.key({ label: "other", models: ["tools"] })
            const send = async (key: string, messages: readonly ChatMessage[]): Promise<void> => {
                assert.equal((await http(gateway.url, "/v1/chat/completions", { key, body: { ...ask, messages, stream } })).status, 200)
            }
            await send(mine, ask.messages)
            // Another key that sends the very same conversation, call id included.
            await send(other, afterFirst)
            assert.deepEqual(server.seen[1]?.body.input, without)
            assert.ok(!JSON.stringify(server.seen[1].body).includes("sealed"))
            await send(mine, afterFirst)
            assert.deepEqual(server.seen[2]?.body.input, withReasoning)
        })
    }

    test("two conversations under one key stay apart, even where a server numbers its calls anew; a changed instruction does not part them", async (t) => {
        const { server, router } = await serve(t, [{ body: answerOf(first) }, ...[1, 2].map(() => ({ body: answerOf([message("Hi.")]) }))])
        await router.chat(ask)
        const rest = [turn(null, "call_1", "weather", '{"city":"Hue"}'), result("call_1", "31C")]
        await router.chat({ ...ask, messages: [{ role: "user", content: "Another person asks." }, ...rest] })
        assert.ok(!JSON.stringify(server.seen[1]?.body.input).includes("sealed"))
        await router.chat({ ...ask, messages: [{ role: "system", content: "It is 12:31." }, question, ...rest] })
        assert.deepEqual((server.seen[2]?.body.input as unknown[]).slice(2, -1), first)
    })

    test("in process, memoryScope separates callers the same way", async (t) => {
        const { server, router } = await serve(t, [{ body: answerOf(first) }, ...[1, 2, 3].map(() => ({ body: answerOf([message("Hi.")]) }))])
        await router.chat(ask, { memoryScope: "a" })
        for (const options of [{ memoryScope: "b" }, {}, { memoryScope: "a" }]) await router.chat({ ...ask, messages: afterFirst }, options)
        assert.deepEqual(server.seen.slice(1).map((request) => request.body.input), [without, without, withReasoning])
    })

    test("a turn is forgotten by age, counted from its last use, and by number", (t) => {
        t.mock.timers.enable({ apis: ["Date"], now: 0 })
        const memory = new ThinkingMemory<string>(3, 1000)
        memory.set("a", "A")
        memory.set("b", "B")
        t.mock.timers.setTime(900)
        assert.equal(memory.get("a"), "A")
        t.mock.timers.setTime(1100)
        assert.equal(memory.get("b"), undefined)
        assert.equal(memory.size, 1)
        assert.equal(memory.get("a"), "A")
        for (const key of ["c", "d", "e"]) memory.set(key, key)
        assert.equal(memory.size, 3)
        assert.equal(memory.get("a"), undefined)
        t.mock.timers.setTime(5000)
        memory.set("f", "F")
        assert.equal(memory.size, 1)
    })

    test("past its age a loop goes on without the old reasoning", async (t) => {
        const { server, router } = await serve(t, [{ body: answerOf(first) }, { body: answerOf([message("Hi.")]) }, { body: answerOf([message("Hi.")]) }])
        await router.chat(ask)
        t.mock.timers.enable({ apis: ["Date"], now: Date.now() + ANSWER_MEMORY_MS - 60_000 })
        await router.chat({ ...ask, messages: afterFirst })
        assert.deepEqual(server.seen[1]?.body.input, withReasoning)
        t.mock.timers.setTime(Date.now() + ANSWER_MEMORY_MS + 1)
        await router.chat({ ...ask, messages: afterFirst })
        assert.deepEqual(server.seen[2]?.body.input, without)
    })

    test("another process, or this one after a restart, goes on with the loop: no call points at reasoning that is not sent", async (t) => {
        const { server, router } = await serve(t, [{ body: answerOf(first) }, { body: answerOf([message("Booked.")]) }, { events: eventsOf([message("Booked.")]) }])
        await router.chat(ask)
        for (const mode of ["unary", "stream"]) {
            const { stdout } = await promisify(execFile)(process.execPath, [fileURLToPath(new URL("./fixtures/responses-process.ts", import.meta.url)), server.baseUrl, mode, JSON.stringify({ ...ask, messages: afterFirst })])
            assert.equal(stdout, "Booked.")
            assert.deepEqual(server.seen.at(-1)?.body.input, without)
        }
        assert.equal(server.seen.length, 3)
    })

    test("a turn the caller changed, or one of another endpoint, goes as the caller wrote it", async (t) => {
        const one = await serve(t, [first, first, first].map((output) => ({ body: answerOf(output) })))
        const two = await serve(t, [{ body: answerOf([message("Hi.")]) }])
        await one.router.chat(ask)
        const sent = async (router: AiRouter, server: ResponsesServer, message: ChatMessage): Promise<unknown> => {
            await router.chat({ ...ask, messages: [question, message, result("call_1", "31C")] })
            return (server.seen.at(-1)?.body.input as unknown[]).slice(1, -1)
        }
        const rebuilt = (said: string, args: string): Json[] => [{ role: "assistant", content: said }, { type: "function_call", call_id: "call_1", name: "weather", arguments: args }]
        assert.deepEqual(await sent(one.router, one.server, turn("Wait.", "call_1", "weather", '{"city":"Hue"}')), rebuilt("Wait.", '{"city":"Hue"}'))
        assert.deepEqual(await sent(one.router, one.server, turn("One moment.", "call_1", "weather", '{"city":"Da Nang"}')), rebuilt("One moment.", '{"city":"Da Nang"}'))
        assert.deepEqual(await sent(two.router, two.server, turn("One moment.", "call_1", "weather", '{"city":"Hue"}')), rebuilt("One moment.", '{"city":"Hue"}'))
    })
})

describe("a failure", () => {
    const failed = (code: string): Json => answerOf([], { status: "failed", error: { code, message: "no" }, usage: null })
    const classOf = (expected: string) => (error: unknown): boolean => error instanceof AiRouterError && error.errorClass === expected

    test("an error status is classified as in chat completions", async (t) => {
        const { router } = await serve(t, [{ status: 400, body: { error: { message: "bad", type: "invalid_request_error", code: null } } }, { status: 401, body: { error: { message: "no", code: "invalid_api_key" } } }])
        await assert.rejects(router.chat(ask), classOf("invalid_request"))
        await assert.rejects(router.chat(ask), classOf("auth"))
    })

    test("a failed answer inside a 200 is a failure, whole and streamed", async (t) => {
        const { router } = await serve(t, [{ body: failed("invalid_prompt") }, { events: [{ type: "response.failed", response: failed("invalid_prompt") }] }, { events: [{ type: "error", code: "invalid_prompt", message: "no", param: null }] }])
        await assert.rejects(router.chat(ask), classOf("invalid_request"))
        for (let round = 0; round < 2; round++) await assert.rejects(drain(router.stream(ask)), classOf("invalid_request"))
    })

    test("a picture the API cannot take is the request's fault: it is not tried again and the key stays in use", async (t) => {
        const codes = ["image_too_large", "failed_to_download_image", "bio_policy", "image_content_policy_violation"]
        const { server, router } = await serve(t, [...codes.map((code) => ({ body: failed(code) })), { events: [{ type: "error", error: { code: "image_too_small", message: "no" } }] }, { body: answerOf([message("Hi.")]) }])
        for (const code of codes) await assert.rejects(router.chat(ask), classOf("invalid_request"), code)
        await assert.rejects(drain(router.stream(ask)), classOf("invalid_request"))
        assert.equal((await router.chat(ask)).choices[0]?.message.content, "Hi.")
        assert.equal(server.seen.length, codes.length + 2)
    })

    test("a stream that is cut never reads as a whole answer", async (t) => {
        const { router } = await serve(t, [{ events: eventsOf([message("31C in Hue.")]).slice(0, -1) }])
        const ends: string[] = []
        await assert.rejects(async () => {
            for await (const chunk of router.stream(ask)) ends.push(...chunk.choices.flatMap((choice) => choice.finish_reason ?? []))
        }, (error) => error instanceof AiRouterError && error.afterFirstToken)
        assert.deepEqual(ends, [])
    })

    // A router of its own for each: a failure rests the key, and the next call would wait for it.
    const broken: [string, Answer][] = [
        ["is not JSON", { events: ["data: {oops\n\n"] }],
        ["failed without a reason", { events: [{ type: "response.failed", response: {} }] }],
        ["has no output", { body: { object: "response", status: "queued" } }],
    ]
    for (const [name, answer] of broken) {
        test(`an answer that ${name} is a failure`, async (t) => {
            const { router } = await serve(t, [answer])
            await assert.rejects("events" in answer ? drain(router.stream(ask)) : router.chat(ask), AiRouterError)
        })
    }
})
