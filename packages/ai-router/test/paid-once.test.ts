import assert from "node:assert/strict"
import { createServer } from "node:http"
import type { Server } from "node:http"
import type { AddressInfo } from "node:net"
import { after, before, describe, test } from "node:test"
import { AiRouterError } from "../src/errors.ts"
import { createFakeProvider, PROVIDER_ERRORS } from "../src/fake.ts"
import type { FakeReply } from "../src/fake.ts"
import { outcomeOfFailure } from "../src/outcome.ts"
import { baseUrlOf, PROVIDER_PRESETS } from "../src/providers.ts"
import { createRouter } from "../src/router.ts"
import { MemoryStateStore } from "../src/store.ts"
import type { HealthRecord } from "../src/store.ts"
import type { ErrorClass, ProviderConfig, ProviderKind, RequestOutcome } from "../src/types.ts"
import { chatBody, harness, http } from "./fixtures/gateway-helpers.ts"
import { ask, drain, provider, setup, sleep } from "./helpers.ts"

/** Three keys over two providers: whatever happens on the first, somebody else would answer. */
const pool = (): ReturnType<typeof provider>[] => [provider("a", ["k1", "k2"], [{ id: "m1" }, { id: "e1", capabilities: ["embeddings"], dimensions: 3 }]), provider("b", ["k1"], [{ id: "m1" }], { weight: 0.1 })]

const failing = (reply: FakeReply, extra: Parameters<typeof setup>[1] = {}): ReturnType<typeof setup> => {
    const world = setup(pool(), extra)
    world.fake.on({ key: "sk-a-k1" }, reply)
    return world
}

const ends = (outcome: RequestOutcome, errorClass?: ErrorClass) => (error: unknown): boolean => {
    assert.ok(error instanceof AiRouterError, `an AiRouterError, not ${String(error)}`)
    assert.equal(error.outcome, outcome)
    if (outcome === "unknown") assert.equal(error.retryable, false, "a lost answer is no reason to ask again")
    if (errorClass !== undefined) assert.equal(error.errorClass, errorClass)
    return true
}

void describe("a request the provider may have done is sent once", () => {
    const lost: readonly (readonly [string, FakeReply, ErrorClass])[] = [
        ...[500, 502, 504, 520, 408, 409, 425, 498].map((status) => [`HTTP ${String(status)}`, { status }, "transient"] as const),
        ...[424, 499].map((status) => [`HTTP ${String(status)}`, { status }, "invalid_request"] as const),
        ["a connection that broke", { error: "network" }, "network"],
        ["a body that is not an object", { body: "not an object" }, "transient"],
        ["an answer without choices", { body: { id: "x" } }, "transient"],
        ["an error inside a 200", PROVIDER_ERRORS.openrouter.in_body, "transient"],
        ["a rate limit inside a 200, which came after the provider had taken the request", { body: { error: { code: 429, message: "Rate limit exceeded" } } }, "rate_limit"],
        ["a 503 of a proxy whose connection to the provider broke", { status: 503, body: "upstream connect error or disconnect/reset before headers. reset reason: connection termination" }, "transient"],
        ["a 503 with a JSON body that is no error of a provider", { status: 503, body: { message: "Service Unavailable" } }, "transient"],
        ["an overload that says not to ask again", { status: 503, headers: { "x-should-retry": "false" } }, "transient"],
    ]
    for (const [name, reply, errorClass] of lost) {
        void test(`${name}: the call ends, and nobody else is asked`, async () => {
            const { router, fake } = failing(reply)
            await assert.rejects(router.chat(ask()), ends("unknown", errorClass))
            assert.equal(fake.calls.length, 1)
        })
    }

    void test("a timeout with four attempts left", async () => {
        const { router, fake } = failing({ latencyMs: 500 })
        await assert.rejects(router.chat(ask(), { policy: { timeoutMs: 30, maxAttempts: 4 } }), ends("unknown", "timeout"))
        assert.equal(fake.calls.length, 1)
    })

    void test("a deadline and a cancellation that catch a request on its way", async () => {
        const late = failing({ latencyMs: 500 })
        await assert.rejects(late.router.chat(ask(), { policy: { deadlineMs: 30 } }), ends("unknown", "deadline"))
        const left = failing({ latencyMs: 500 })
        await assert.rejects(left.router.chat(ask(), { signal: AbortSignal.timeout(30) }), ends("unknown", "cancelled"))
    })

    void test("embeddings of the wrong length", async () => {
        const { router, fake } = failing({ embedding: [1, 2] })
        await assert.rejects(router.embeddings({ model: "e1", input: "x" }), ends("unknown", "transient"))
        assert.equal(fake.calls.length, 1)
    })

    const broken: readonly (readonly [string, FakeReply])[] = [
        ["breaks before its first token", { stream: { chunks: ["a"], failAfter: 0 } }],
        ["sends an error before its first token", { stream: { chunks: ["a"], failAfter: 0, failWith: "error-event" } }],
        ["is answered with a 500", { status: 500 }],
    ]
    for (const [name, reply] of broken) {
        void test(`a stream that ${name}`, async () => {
            const { router, fake } = failing(reply)
            await assert.rejects(drain(router.stream(ask())), ends("unknown"))
            assert.equal(fake.calls.length, 1)
        })
    }

    /** A store that is away for the first question after `away` was set. */
    class FlakyStore extends MemoryStateStore {
        away = false
        override get(key: string): HealthRecord | undefined {
            if (!this.away) return super.get(key)
            this.away = false
            throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED", syscall: "connect" })
        }
    }

    for (const [name, reply] of [["the answer", {}], ["a lost answer", { status: 500 }]] as const) {
        void test(`a store that is away right after ${name}: its error is not the provider's`, async () => {
            const store = new FlakyStore()
            const fake = createFakeProvider().on({}, reply)
            const { router } = setup(pool(), { store, fetch: async (input, init) => {
                const response = await fake.fetch(input, init)
                store.away = true
                return response
            } })
            await assert.rejects(router.chat(ask()), ends("unknown"))
            assert.equal(fake.calls.length, 1)
        })
    }

    void test("a reader that stops early while the store is away", async () => {
        const store = new FlakyStore()
        const { router, fake } = setup(pool(), { store })
        const read = async (): Promise<void> => {
            for await (const chunk of router.stream(ask())) {
                assert.ok(chunk)
                store.away = true
                break
            }
        }
        await assert.rejects(read(), ends("unknown"))
        assert.equal(fake.calls.length, 1)
    })
})

void describe("a store that is away when a probe is given back", () => {
    /** One key that failed once and is asked again: the attempt holds a lease, and the store is away when it ends. */
    async function halfOpen(second: FakeReply): Promise<ReturnType<typeof setup> & { gaveBack: () => number }> {
        let released = 0
        class AwayStore extends MemoryStateStore {
            override release(): void {
                released += 1
                throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED", syscall: "connect" })
            }
        }
        const world = setup([provider("a", ["k1"], [{ id: "m1" }])], { store: new AwayStore(), resilience: { keyBreaker: { failureThreshold: 1, cooldownMs: 20, maxCooldownMs: 20 } } })
        world.fake.on({}, { status: 503 })
        await assert.rejects(world.router.chat(ask(), { policy: { maxAttempts: 1 } }))
        await sleep(60)
        world.fake.reset()
        world.fake.on({}, second)
        return { ...world, gaveBack: () => released }
    }

    void test("a paid answer reaches the caller", async () => {
        const one = await halfOpen({})
        assert.equal((await one.router.chat(ask())).routing.attempts, 1)
        const two = await halfOpen({})
        assert.ok((await drain(two.router.stream(ask()))).length > 0)
        assert.deepEqual([one.gaveBack(), two.gaveBack()], [1, 1])
    })

    void test("a lost answer stays a lost answer", async () => {
        await assert.rejects((await halfOpen({ status: 500 })).router.chat(ask()), ends("unknown", "transient"))
    })

    void test("a call that waits for the only free place is woken", async () => {
        const { router } = await halfOpen({ latencyMs: 50 })
        const started = Date.now()
        await Promise.all([router.chat(ask()), router.chat(ask())])
        assert.ok(Date.now() - started < 5_000)
    })
})

void describe("a request the provider surely did not do goes to the next key or provider", () => {
    const refused: readonly (readonly [string, FakeReply])[] = [
        ...[429, 503, 529, 401, 402, 403].map((status) => [`HTTP ${String(status)}`, { status }] as const),
        ["a connection that was refused", { error: "refused" }],
    ]
    for (const [name, reply] of refused) {
        void test(name, async () => {
            const { router, fake } = failing(reply)
            assert.equal((await router.chat(ask())).routing.attempts, 2)
            assert.equal(fake.calls.length, 2)
            const streamed = failing(reply)
            assert.ok((await drain(streamed.router.stream(ask()))).length > 0)
            assert.equal(streamed.fake.calls.length, 2)
        })
    }

    void test("Groq's 498: at capacity, not processed", async () => {
        const { router, fake } = setup([provider("g", ["k1", "k2"], [{ id: "m1" }], { kind: "groq" })])
        fake.on({ key: "sk-g-k1" }, PROVIDER_ERRORS.groq.overloaded)
        assert.equal((await router.chat(ask())).routing.key, "k2")
    })

    /** Two keys of one vendor at its own address. */
    const vendor = (kind: ProviderKind, reply: FakeReply, extra: Partial<ProviderConfig> = {}): ReturnType<typeof setup> => {
        const world = setup([provider("v", ["k1", "k2"], [{ id: "m1" }], { kind, baseUrl: baseUrlOf({ kind, id: "v", keys: [], models: [] }) || "https://v.test/v1", ...extra })])
        world.fake.on({ key: "sk-v-k1" }, reply)
        return world
    }

    for (const [kind, free] of [["gemini", [500, 502, 504]], ["groq", [500, 502]]] as const) {
        void test(`a 5xx answer of ${kind}, whose page says that it is not billed`, async () => {
            for (const status of free) {
                const { router, fake } = vendor(kind, { status })
                assert.equal((await router.chat(ask())).routing.key, "k2")
                assert.equal(fake.calls.length, 2)
                assert.ok((await drain(vendor(kind, { status }).router.stream(ask()))).length > 0)
            }
            const all = vendor(kind, { status: 500 })
            all.fake.on({}, { status: 500 })
            await assert.rejects(all.router.chat(ask(), { policy: { maxAttempts: 2 } }), ends("not_made", "transient"))
        })

        void test(`but nothing else of ${kind}: a timeout, a broken connection or stream, an error in a 200, a "do not retry", a proxy in its place`, async () => {
            const lost: readonly (readonly [FakeReply, Partial<ProviderConfig>])[] = [
                [{ latencyMs: 500 }, {}],
                [{ error: "network" }, {}],
                [{ body: { error: { code: 500, message: "x" } } }, {}],
                [{ status: 500, headers: { "x-should-retry": "false" } }, {}],
                [{ status: 502, body: "<html>Bad Gateway</html>" }, {}],
                [{ status: 500 }, { baseUrl: "https://proxy.test/v1" }],
            ]
            for (const [reply, extra] of lost) {
                const { router, fake } = vendor(kind, reply, extra)
                await assert.rejects(router.chat(ask(), { policy: { timeoutMs: 100 } }), ends("unknown"))
                assert.equal(fake.calls.length, 1)
            }
            const { router, fake } = vendor(kind, { stream: { chunks: ["a"], failAfter: 0 } })
            await assert.rejects(drain(router.stream(ask())), ends("unknown"))
            assert.equal(fake.calls.length, 1)
        })
    }

    void test("a 504 and a 524 of Groq, which its page does not name", async () => {
        for (const status of [504, 524]) {
            const { router, fake } = vendor("groq", { status })
            await assert.rejects(router.chat(ask()), ends("unknown", "transient"))
            assert.equal(fake.calls.length, 1)
        }
    })

    void test("no other vendor: a 500 ends the call where the page is silent on what it costs", async () => {
        const silent = Object.values(PROVIDER_PRESETS).filter(({ kind }) => kind !== "gemini" && kind !== "groq")
        assert.equal(silent.length, 7)
        for (const { kind } of silent) {
            const { router, fake } = vendor(kind, { status: 500 })
            await assert.rejects(router.chat(ask()), ends("unknown", "transient"))
            assert.equal(fake.calls.length, 1, kind)
        }
    })

    void test("when all of them refuse, the call says that nothing was done", async () => {
        const { router, fake } = setup(pool())
        fake.on({}, { status: 503 })
        await assert.rejects(router.chat(ask(), { policy: { maxAttempts: 3 } }), (error: unknown) => ends("not_made", "transient")(error) && error instanceof AiRouterError && error.retryable)
        assert.equal(fake.calls.length, 3)
    })

    void test("a caller's mistake, and a call stopped before anything was sent, were not done either", async () => {
        const { router, fake } = failing({ status: 400 })
        await assert.rejects(router.chat(ask()), ends("not_made", "invalid_request"))
        await assert.rejects(router.chat(ask(), { signal: AbortSignal.abort() }), ends("not_made", "cancelled"))
        assert.equal(fake.calls.length, 1)
        const waiting = setup([provider("a", ["k1"], [{ id: "m1" }])])
        waiting.fake.on({}, { status: 429, headers: { "retry-after": "2" } })
        await assert.rejects(waiting.router.chat(ask(), { signal: AbortSignal.timeout(30) }), ends("not_made", "cancelled"))
    })
})

void describe("the error speaks for the whole call", () => {
    void test("a refusal, then a lost answer: unknown, and two attempts that each say what became of them", async () => {
        const { router, fake } = failing({ status: 429 })
        fake.on({ key: "sk-a-k2" }, { status: 500 }).on({ key: "sk-b-k1" }, { status: 500 })
        await assert.rejects(router.chat(ask()), (error: unknown) => {
            assert.ok(ends("unknown", "transient")(error) && error instanceof AiRouterError)
            assert.deepEqual(error.attempts.map(({ outcome }) => outcome), ["not_made", "unknown"])
            return true
        })
        assert.equal(fake.calls.length, 2)
    })

    void test("with repeats allowed, a refusal at the end does not hide the lost answer before it", async () => {
        const { router, fake } = setup([provider("a", ["k1"], [{ id: "m1" }]), provider("b", ["k1"], [{ id: "m1" }], { weight: 0.1 })])
        fake.on({ baseUrl: "https://a.test" }, { status: 500 }).on({ baseUrl: "https://b.test" }, { status: 503 })
        await assert.rejects(router.chat(ask(), { policy: { repeatUnknown: true, maxAttempts: 2 } }), ends("unknown"))
        assert.equal(fake.calls.length, 2)
    })
})

void describe("repeatUnknown", () => {
    void test("allows the repeat for the pool, for a profile and for one call; a call can take it back", async () => {
        const whole = failing({ status: 500 }, { defaults: { repeatUnknown: true } })
        assert.equal((await whole.router.chat(ask())).routing.attempts, 2)
        const streamed = failing({ stream: { chunks: ["a"], failAfter: 0 } }, { defaults: { repeatUnknown: true } })
        assert.ok((await drain(streamed.router.stream(ask()))).length > 0)
        assert.equal(streamed.fake.calls.length, 2)
        const profiled = failing({ status: 500 }, { profiles: { index: { model: "m1", repeatUnknown: true } } })
        assert.equal((await profiled.router.chat({ messages: ask().messages }, { profile: "index" })).routing.attempts, 2)
        assert.equal((await failing({ latencyMs: 300 }).router.chat(ask(), { policy: { repeatUnknown: true, timeoutMs: 30 } })).routing.attempts, 2)
        await assert.rejects(failing({ status: 500 }, { defaults: { repeatUnknown: true } }).router.chat(ask(), { policy: { repeatUnknown: false } }), ends("unknown"))
    })
})

void describe("over real sockets", () => {
    let server: Server
    let taken = 0
    let port = 0
    let closedPort = 0

    before(async () => {
        server = createServer((request, response) => {
            request.resume().on("end", () => {
                taken += 1
                if (request.headers.authorization === "Bearer cut") request.socket.destroy()
                else response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: "1", object: "chat.completion", created: 1, model: "m1", choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }] }))
            })
        })
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
        port = (server.address() as AddressInfo).port
        const other = createServer()
        await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", resolve))
        closedPort = (other.address() as AddressInfo).port
        await new Promise((resolve) => other.close(resolve))
    })
    after(() => new Promise((resolve) => server.close(resolve)))

    const two = (first: { readonly port: number; readonly key: string }): ReturnType<typeof createRouter> =>
        createRouter({
            random: () => 0,
            providers: [
                { id: "first", baseUrl: `http://127.0.0.1:${String(first.port)}/v1`, keys: [{ alias: "k", resolve: () => first.key }], models: [{ id: "m1" }] },
                { id: "second", baseUrl: `http://127.0.0.1:${String(port)}/v1`, keys: [{ alias: "k", resolve: () => "fine" }], models: [{ id: "m1" }] },
            ],
        })
    const inOrder = { policy: { candidates: [{ model: "m1", provider: "first" }, { model: "m1", provider: "second" }] } }

    void test("a connection cut after the request was taken: one request", async () => {
        taken = 0
        await assert.rejects(two({ port, key: "cut" }).chat({ messages: ask().messages }, inOrder), ends("unknown", "network"))
        assert.equal(taken, 1)
    })

    void test("a port nobody listens on: the other provider answers", async () => {
        taken = 0
        assert.equal((await two({ port: closedPort, key: "fine" }).chat({ messages: ask().messages }, inOrder)).routing.provider, "second")
        assert.equal(taken, 1)
    })
})

void describe("what an error of the request says", () => {
    const failed = (cause: unknown): unknown => new TypeError("fetch failed", { cause })
    const system = (code: string, syscall?: string): Error => Object.assign(new Error(code), { code, ...(syscall === undefined ? {} : { syscall }) })

    void test("not made: the connection was never opened", () => {
        for (const cause of [system("ECONNREFUSED", "connect"), system("ENOTFOUND", "getaddrinfo"), system("EAI_AGAIN"), system("UND_ERR_CONNECT_TIMEOUT"), system("ETIMEDOUT", "connect")]) assert.equal(outcomeOfFailure(failed(cause)), "not_made")
        assert.equal(outcomeOfFailure(failed(new AggregateError([system("ECONNREFUSED", "connect"), system("ETIMEDOUT", "connect")]))), "not_made")
    })

    void test("unknown: anything else", () => {
        for (const cause of [system("ECONNRESET", "read"), system("UND_ERR_SOCKET"), system("ETIMEDOUT", "read"), system("UND_ERR_HEADERS_TIMEOUT"), new AggregateError([system("ECONNREFUSED", "connect"), system("ECONNRESET", "read")]), undefined]) assert.equal(outcomeOfFailure(failed(cause)), "unknown")
    })

    void test("an error somebody else builds has the outcome of its class unless it names one", () => {
        assert.deepEqual([new AiRouterError({ errorClass: "rate_limit", message: "x" }).retryable, new AiRouterError({ errorClass: "timeout", message: "x" }).outcome], [true, "unknown"])
        assert.equal(new AiRouterError({ errorClass: "timeout", message: "x", outcome: "not_made" }).retryable, true)
    })
})

void describe("the gateway", () => {
    void test("says when a request may have been done, and stops the SDKs that would ask again by themselves", async (t) => {
        const h = await harness()
        t.after(() => h.close())
        const key = await h.key()
        for (const stream of [false, true]) {
            h.fake.reset()
            h.fake.on({}, { status: 500 })
            const lost = await http(h.url, "/v1/chat/completions", { key, body: { ...chatBody("m1"), stream } })
            assert.deepEqual([lost.status, lost.headers.get("x-should-retry"), Reflect.get(lost.json.error as object, "outcome"), h.fake.calls.length], [502, "false", "unknown", 1])
            h.fake.reset()
            h.fake.on({}, { status: 503 })
            const refused = await http(h.url, "/v1/chat/completions", { key, body: { ...chatBody("m1"), stream } })
            assert.deepEqual([refused.status, refused.headers.get("x-should-retry"), Reflect.get(refused.json.error as object, "outcome"), h.fake.calls.length], [502, null, "not_made", 2])
        }
        const own = await http(h.url, "/v1/chat/completions", { key, body: { model: "m1" } })
        assert.deepEqual([own.status, own.headers.get("x-should-retry"), Reflect.get(own.json.error as object, "outcome")], [400, null, undefined])
    })
})
