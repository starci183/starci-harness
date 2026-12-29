import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"
import { chatBody, events, harness, http, UPSTREAM_SECRET } from "./fixtures/gateway-helpers.ts"
import type { Harness, Reply } from "./fixtures/gateway-helpers.ts"

interface Failed {
    readonly provider?: string
    readonly model?: string
    readonly upstream_status?: number
    readonly code?: string
    readonly error_class?: string
}

const failedOf = (reply: Reply): Failed => reply.json.error as Failed

const SHAPES = [
    { path: "/v1/chat/completions", provider: "a" },
    { path: "/v1/messages", provider: "claude" },
] as const

describe("a failed call names who failed", () => {
    let h: Harness
    let key = ""

    before(async () => {
        h = await harness({}, (fake) => ({
            providers: [
                { id: "a", baseUrl: "https://a.test/v1", keys: [{ alias: "alias-openai", resolve: () => UPSTREAM_SECRET }], models: [{ id: "m1" }] },
                { id: "claude", kind: "anthropic", baseUrl: "https://claude.test/v1", keys: [{ alias: "alias-claude", resolve: () => UPSTREAM_SECRET }], models: [{ id: "c1" }] },
            ],
            defaults: { maxAttempts: 1 },
            resilience: { keyBreaker: { failureThreshold: 100 }, providerBreaker: { failureThreshold: 100 } },
            fetch: fake.fetch,
        }))
        key = await h.key()
    })
    after(() => h.close())

    const call = (path: string, stream = false): Promise<Reply> => http(h.url, path, { key, body: chatBody(path === "/v1/messages" ? "c1" : "m1", { max_tokens: 5, ...(stream ? { stream: true } : {}) }) })

    /** The error object is named in full, and never by the key's alias or value. */
    function names(error: Failed, provider: string, status: number | undefined): void {
        assert.equal(error.provider, provider)
        assert.equal(error.model, provider === "a" ? "m1" : "c1")
        assert.equal(error.upstream_status, status)
        assert.equal("key" in error, false)
    }

    for (const { path, provider } of SHAPES) {
        test(`${path}: provider, model and upstream_status of a refused call, plain and before the first token`, async () => {
            h.fake.on({}, { status: 500 })
            for (const stream of [false, true]) {
                const reply = await call(path, stream)
                assert.equal(reply.status, 502)
                names(failedOf(reply), provider, 500)
                assert.equal(failedOf(reply).error_class, "transient")
                assert.ok(!reply.text.includes("alias-") && !reply.text.includes(UPSTREAM_SECRET))
            }
        })

        test(`${path}: the error a stream ends with after its first token names them`, async () => {
            h.fake.on({}, { stream: { chunks: ["a", "b"], failAfter: 1, failWith: "error-event" } })
            const reply = await call(path, true)
            assert.equal(reply.status, 200)
            const last = JSON.parse(events(reply.text.replace(/^event: .*\n/gm, "")).at(-1) ?? "{}") as { error: Failed }
            // An error inside a 200 stream has no status of its own.
            names(last.error, provider, undefined)
            assert.equal(typeof last.error.error_class, "string")
        })
    }

    test("a refusal of the gateway itself names nobody", async () => {
        const reply = await http(h.url, "/v1/chat/completions", { key, body: chatBody("nobody") })
        const error = failedOf(reply)
        assert.deepEqual([error.provider, error.model, error.upstream_status, error.error_class], [undefined, undefined, undefined, undefined])
    })
})
