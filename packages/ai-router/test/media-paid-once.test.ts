import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { createMedia, MediaError } from "../src/media.ts"
import type { MediaOptions } from "../src/media.ts"
import type { RequestOutcome } from "../src/types.ts"

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } })
const picture = (): Response => json({ data: [{ b64_json: "YQ==" }], steps: [{ type: "model_output", content: [{ type: "image", data: "YQ==", mime_type: "image/png" }] }] })
const system = (code: string, syscall: string): Error => new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code, syscall }) })
/** An error the vendor itself wrote. */
const own = { error: { message: "failed" } }
/** A body that breaks off after its first byte. */
const cut = (): Response => new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array([123])); controller.error(new Error("terminated")) } }), { status: 200 })
const env = { OPENAI_API_KEY: "sk-1", OPENAI_API_KEY_2: "sk-2", GEMINI_API_KEY: "g-1", ELEVENLABS_API_KEY: "xi", ELEVENLABS_VOICE_ID: "v" }

/** Media whose first request fails and whose every later one succeeds: `asked` counts what may be paid. */
function world(first: () => Response, extra: MediaOptions = {}, later: () => Response = picture): { media: ReturnType<typeof createMedia>; asked: string[] } {
    const asked: string[] = []
    const fetch = (url: string): Promise<Response> => {
        asked.push(new URL(url).host)
        return new Promise((resolve) => { resolve(asked.length === 1 ? first() : later()) })
    }
    return { asked, media: createMedia({ env, fetch, ...extra }) }
}

const ends = (outcome: RequestOutcome, retryable: boolean) => (error: unknown): boolean => {
    assert.ok(error instanceof MediaError, `a MediaError, not ${String(error)}`)
    assert.deepEqual([error.outcome, error.retryable], [outcome, retryable])
    return true
}
const breaks = (error: Error) => (): Response => { throw error }

void describe("a picture the provider may have made is asked for once", () => {
    const lost: readonly (readonly [string, () => Response])[] = [
        ...[500, 502, 504, 408, 409, 425].map((status) => [`HTTP ${String(status)}`, () => json(own, status)] as const),
        ["a 503 that says not to ask again", () => json(own, 503, { "x-should-retry": "false" })],
        ["a 503 of a proxy", () => new Response("upstream connect error", { status: 503 })],
        ["a timeout", breaks(new DOMException("timed out", "TimeoutError"))],
        ["a connection that broke", breaks(system("ECONNRESET", "read"))],
        ["an answer that broke off", cut],
        ["an answer without a picture", () => json({ data: [] })],
    ]
    for (const [name, first] of lost) {
        void test(`${name}: no other key, model or provider is asked`, async () => {
            const { media, asked } = world(first)
            await assert.rejects(media.generateImage({ prompt: "x" }), ends("unknown", false))
            assert.equal(asked.length, 1)
        })
    }

    void test("speech that broke off", async () => {
        const { media, asked } = world(cut)
        await assert.rejects(media.synthesizeSpeech({ text: "x" }), ends("unknown", false))
        assert.equal(asked.length, 1)
    })

    void test("ElevenLabs says nothing of what a 500 costs", async () => {
        const { media } = world(() => json(own, 500))
        await assert.rejects(media.synthesizeSpeech({ text: "x", provider: "elevenlabs" }), ends("unknown", false))
    })

    void test("the second picture of a call is refused after the first was made", async () => {
        const { media, asked } = world(picture, {}, () => json(own, 429))
        await assert.rejects(media.generateImage({ prompt: "x", n: 2, provider: "google" }), ends("unknown", false))
        assert.equal(asked.length, 2)
    })
})

void describe("a picture the provider surely did not make, or does not bill, is asked for elsewhere", () => {
    const refused: readonly (readonly [string, () => Response])[] = [
        ...[429, 503, 401, 403].map((status) => [`HTTP ${String(status)}`, () => json(own, status)] as const),
        ["a connection that was refused", breaks(system("ECONNREFUSED", "connect"))],
    ]
    for (const [name, first] of refused) {
        void test(name, async () => {
            const { media, asked } = world(first)
            assert.equal((await media.generateImage({ prompt: "x" })).images.length, 1)
            assert.equal(asked.length, 2)
        })
    }

    void test("ElevenLabs at capacity, in its own shape of an error", async () => {
        const { media } = world(() => json({ detail: { status: "system_busy", message: "busy" } }, 503))
        await assert.rejects(media.synthesizeSpeech({ text: "x", provider: "elevenlabs" }), ends("not_made", true))
    })

    void test("a 5xx answer of Google", async () => {
        const { media, asked } = world(() => json(own, 500))
        assert.equal((await media.generateImage({ prompt: "x", provider: "google" })).images.length, 1)
        assert.equal(asked.length, 2)
        await assert.rejects(world(() => json(own, 500), {}, () => json(own, 500)).media.generateImage({ prompt: "x", provider: "google" }), ends("not_made", true))
    })

    void test("but not of a proxy in Google's place, nor a timeout of Google", async () => {
        for (const [first, extra] of [[(): Response => json(own, 500), { baseUrls: { google: "https://proxy.test/v1beta" } }], [breaks(new DOMException("timed out", "TimeoutError")), {}]] as const) {
            const { media, asked } = world(first, extra)
            await assert.rejects(media.generateImage({ prompt: "x", provider: "google" }), ends("unknown", false))
            assert.equal(asked.length, 1)
        }
    })
})

void describe("a video that failed says whether it may be paid", () => {
    const failed: readonly (readonly [string, () => Response, RequestOutcome])[] = [
        ["a timeout", breaks(new DOMException("timed out", "TimeoutError")), "unknown"],
        ["an answer that broke off", cut, "unknown"],
        ["an answer without a video", () => json({ steps: [] }), "unknown"],
        ["a 500, which Google does not bill", () => json(own, 500), "not_made"],
        ["a refused prompt", () => json({ error: { message: "blocked by safety policy" } }, 400), "not_made"],
    ]
    for (const [name, first, outcome] of failed) {
        void test(name, async () => {
            const { media } = world(first)
            const { jobId } = await media.startVideo({ prompt: "x" })
            let state = await media.getVideo(jobId)
            for (let turn = 0; turn < 50 && state.status === "running"; turn++) {
                await new Promise((resolve) => { setImmediate(resolve) })
                state = await media.getVideo(jobId)
            }
            assert.equal(state.status, "failed")
            assert.equal(state.outcome, outcome)
        })
    }
})
