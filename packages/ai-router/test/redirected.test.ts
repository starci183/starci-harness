import assert from "node:assert/strict"
import { createServer } from "node:http"
import type { IncomingHttpHeaders, Server } from "node:http"
import type { AddressInfo } from "node:net"
import { after, before, beforeEach, describe, test } from "node:test"
import { AiRouterError } from "../src/errors.ts"
import { createRoutedModels } from "../src/langchain/index.ts"
import { fetchOpenRouterModels } from "../src/known-models.ts"
import { probeLocal } from "../src/local.ts"
import { createMedia, MediaError } from "../src/media.ts"
import { createRouter } from "../src/router.ts"
import type { ProviderConfig } from "../src/types.ts"
import { ask, drain } from "./helpers.ts"

/** One request a server took: `POST /v1/chat/completions`. */
interface Taken {
    readonly line: string
    readonly headers: IncomingHttpHeaders
}

const portOf = (server: Server): number => (server.address() as AddressInfo).port
const listen = async (server: Server): Promise<Server> => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    return server
}
const picture = { data: [{ b64_json: "YQ==" }], steps: [{ type: "model_output", content: [{ type: "image", data: "YQ==", mime_type: "image/png" }] }] }
const chat = { id: "1", object: "chat.completion", created: 1, model: "m1", choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }] }

void describe("a request that was taken and redirected is sent once", () => {
    /** Takes a request, and sends its client on to `target`. */
    let sender: Server
    /** Would answer whatever it is asked. */
    let willing: Server
    let closedPort = 0
    let status = 302
    let target = ""
    const bySender: Taken[] = []
    const byWilling: Taken[] = []

    before(async () => {
        const note = (list: Taken[], request: { method?: string | undefined; url?: string | undefined; headers: IncomingHttpHeaders }): void => {
            list.push({ line: `${String(request.method)} ${String(request.url)}`, headers: request.headers })
        }
        sender = await listen(createServer((request, response) => {
            request.resume().on("end", () => {
                note(bySender, request)
                response.writeHead(status, { location: `${target}${String(request.url)}?ticket=secret` }).end("<html>moved</html>")
            })
        }))
        willing = await listen(createServer((request, response) => {
            request.resume().on("end", () => {
                note(byWilling, request)
                const body = request.method === "GET" ? { data: [{ id: "m1" }] } : { ...chat, ...picture }
                response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body))
            })
        }))
        const gone = await listen(createServer())
        closedPort = portOf(gone)
        await new Promise((resolve) => gone.close(resolve))
    })
    after(async () => {
        for (const server of [sender, willing]) {
            server.closeAllConnections()
            await new Promise((resolve) => server.close(resolve))
        }
    })
    beforeEach(() => {
        bySender.length = 0
        byWilling.length = 0
    })

    const at = (port: number): string => `http://127.0.0.1:${String(port)}`
    const one = (id: string, port: number): ProviderConfig => ({
        id,
        baseUrl: `${at(port)}/v1`,
        keys: [{ alias: "k", resolve: () => "sk-1" }],
        models: [{ id: "m1" }, { id: "e1", capabilities: ["embeddings"], dimensions: 3 }],
    })
    const router = (): ReturnType<typeof createRouter> => createRouter({ random: () => 0, providers: [one("first", portOf(sender)), one("second", portOf(willing))] })
    const inOrder = { policy: { candidates: [{ model: "m1", provider: "first" }, { model: "m1", provider: "second" }] } }

    const lost = (error: unknown): boolean => {
        assert.ok(error instanceof AiRouterError, `an AiRouterError, not ${String(error)}`)
        assert.deepEqual([error.outcome, error.retryable, error.errorClass, error.status], ["unknown", false, "transient", status])
        assert.match(error.message, new RegExp(`redirect.*${target}`))
        assert.doesNotMatch(error.message, /secret|html/, "neither the rest of the address nor the page")
        return true
    }

    const targets = [["a server that is away", () => at(closedPort)], ["a server that would answer", () => at(portOf(willing))]] as const
    for (const redirect of [301, 302, 303, 307, 308]) {
        for (const [where, address] of targets) {
            const name = `HTTP ${String(redirect)} to ${where}`

            void test(`${name}: a chat ends, and nobody else is asked`, async () => {
                status = redirect
                target = address()
                await assert.rejects(router().chat({ messages: ask().messages }, inOrder), lost)
                assert.deepEqual([bySender.length, byWilling.length], [1, 0])
            })

            void test(`${name}: a picture is asked for once`, async () => {
                status = redirect
                target = address()
                const media = createMedia({ env: { OPENAI_API_KEY: "sk-1", GEMINI_API_KEY: "g-1" }, baseUrls: { openai: `${at(portOf(sender))}/v1`, google: `${at(portOf(willing))}/v1` } })
                await assert.rejects(media.generateImage({ prompt: "x" }), (error: unknown) => {
                    assert.ok(error instanceof MediaError, `a MediaError, not ${String(error)}`)
                    assert.deepEqual([error.outcome, error.retryable, error.failureClass, error.status], ["unknown", false, "transient", redirect])
                    assert.match(error.message, new RegExp(`redirect.*${target}`))
                    assert.doesNotMatch(error.message, /secret|html/)
                    return true
                })
                assert.deepEqual([bySender.length, byWilling.length], [1, 0])
            })
        }
    }

    void test("a stream and embeddings", async () => {
        status = 307
        target = at(closedPort)
        await assert.rejects(drain(router().stream({ messages: ask().messages }, inOrder)), lost)
        await assert.rejects(createRouter({ providers: [one("first", portOf(sender))] }).embeddings({ model: "e1", input: "x" }), lost)
        assert.deepEqual([bySender.length, byWilling.length], [2, 0])
    })

    void test("speech and a video", async () => {
        status = 302
        target = at(closedPort)
        const base = `${at(portOf(sender))}/v1`
        const media = createMedia({ env: { GEMINI_API_KEY: "g-1", ELEVENLABS_API_KEY: "xi", ELEVENLABS_VOICE_ID: "v" }, baseUrls: { google: base, elevenlabs: base } })
        await assert.rejects(media.synthesizeSpeech({ text: "x" }), (error: unknown) => error instanceof MediaError && error.outcome === "unknown")
        const { jobId } = await media.startVideo({ prompt: "x" })
        let state = await media.getVideo(jobId)
        for (let turn = 0; state.status === "running" && turn < 500; turn += 1) {
            await new Promise((resolve) => setTimeout(resolve, 10))
            state = await media.getVideo(jobId)
        }
        assert.ok(state.status === "failed")
        assert.equal(state.outcome, "unknown")
        assert.equal(bySender.length, 2)
    })

    void test("the LangChain clients give the caller the redirect, and no error of a connection", async () => {
        status = 307
        const reads = createServer((request, response) => {
            // The catalog is read here; the calls are sent on, as a proxy before the gateway does.
            if (request.method === "GET") response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: "o", kinds: ["openai"], serves: ["chat"] }, { id: "a", kinds: ["anthropic"], serves: ["chat"] }, { id: "e", kinds: ["openai"], serves: ["embeddings"] }] }))
            else request.resume().on("end", () => { bySender.push({ line: String(request.url), headers: request.headers }); response.writeHead(status, { location: at(closedPort) }).end() })
        })
        await listen(reads)
        try {
            const ai = createRoutedModels({ gatewayUrl: at(portOf(reads)), virtualKey: "vk" })
            const redirected = (error: unknown): boolean => {
                assert.equal(Reflect.get(error as object, "status"), 307, String(error))
                return true
            }
            await assert.rejects((await ai.chat("o")).model.invoke("x"), redirected)
            await assert.rejects((await ai.chat("a")).model.invoke("x"), redirected)
            await assert.rejects((await ai.embeddings("e")).embeddings.embedQuery("x"), redirected)
            assert.equal(bySender.length, 3)
        } finally {
            reads.closeAllConnections()
            await new Promise((resolve) => reads.close(resolve))
        }
    })

    void test("the check of a self-hosted server refuses an address that every call would refuse", async () => {
        status = 308
        target = at(portOf(willing))
        await assert.rejects(probeLocal({ baseUrl: `${at(portOf(sender))}/v1` }), (error: unknown) => {
            assert.ok(error instanceof AiRouterError, `an AiRouterError, not ${String(error)}`)
            assert.deepEqual([error.errorClass, error.outcome, error.status], ["transient", "not_made", 308])
            assert.match(error.message, new RegExp(`redirect.*${target}`))
            assert.doesNotMatch(error.message, /secret|html/)
            return true
        })
        assert.deepEqual([bySender.length, byWilling.length], [1, 0])
    })

    void test("a redirect within the same server says so, and one without an address stays readable", async () => {
        status = 307
        target = "/moved"
        const base = at(portOf(sender))
        await assert.rejects(probeLocal({ baseUrl: `${base}/v1` }), (error: unknown) => error instanceof Error && error.message.endsWith(`a redirect to another path of ${base}, which is not followed: set the base URL to the final address`))
        const bare = (): Promise<Response> => Promise.resolve(new Response(null, { status: 302 }))
        await assert.rejects(probeLocal({ baseUrl: `${base}/v1`, fetch: bare }), /HTTP 302: a redirect, which is not followed/)
    })

    void test("a catalog that costs nothing still follows", async () => {
        status = 302
        target = at(portOf(willing))
        assert.deepEqual((await fetchOpenRouterModels({ baseUrl: `${at(portOf(sender))}/v1`, ttlMs: 0 })).map(({ id }) => id), ["m1"])
    })
})
