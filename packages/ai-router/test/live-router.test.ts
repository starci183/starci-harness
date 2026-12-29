import assert from "node:assert/strict"
import { describe, test } from "node:test"
import type { TestContext } from "node:test"
import { AiRouterError } from "../src/errors.ts"
import { createLiveRouter, createRouter } from "../src/router.ts"
import type { LiveRouter, ModelPolicy, PoolConfig, ProviderConfig } from "../src/types.ts"
import { flush, gate, keyed } from "./fixtures/live-helpers.ts"
import { ask, drain, record } from "./helpers.ts"

function live(providers: readonly ProviderConfig[], extra: Partial<PoolConfig> = {}): { net: ReturnType<typeof gate>; router: LiveRouter } {
    const net = gate()
    const router = createLiveRouter({ providers, fetch: net.fetch, random: () => 0.5, resilience: { backoff: { baseMs: 1, maxMs: 1 } }, ...extra })
    return { net, router }
}

/** Stops the timers of a test: only a release or a replace can wake a waiting call. */
function still(t: TestContext): void {
    t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.now() })
}

const failsAs = (errorClass: string, message?: RegExp) => (error: unknown): boolean => {
    assert.ok(error instanceof AiRouterError, String(error))
    assert.equal(error.errorClass, errorClass, error.message)
    if (message !== undefined) assert.match(error.message, message)
    return true
}

async function answerOne(net: ReturnType<typeof gate>, work: Promise<unknown>): Promise<string> {
    const held = await net.next()
    held.answer()
    await work
    return held.key
}

describe("a live router with no provider", () => {
    test("every call fails no_candidate, also with a profile or a model, and the reads answer empty", async () => {
        const { router, net } = live([], { profiles: { chat: { model: "m1" } } })
        const empty = failsAs("no_candidate", /the pool holds no provider/)
        await assert.rejects(router.chat(ask()), empty)
        await assert.rejects(router.chat({ messages: [] }, { profile: "nope" }), empty)
        await assert.rejects(router.embeddings({ model: "e1", input: "x" }), empty)
        await assert.rejects(router.messages({ model: "m1", messages: [], max_tokens: 1 }), empty)
        assert.throws(() => {
            router.stream(ask())
        }, empty)
        assert.throws(() => {
            router.messagesStream({ model: "m1", messages: [], max_tokens: 1 })
        }, empty)
        assert.deepEqual(router.catalog(), { defaults: { fallbacks: [] }, providers: [], profiles: [], models: [] })
        assert.deepEqual(router.availableModels(), [])
        assert.deepEqual((await router.health()).providers, [])
        assert.deepEqual(router.stats(), { requests: 0, succeeded: 0, failed: 0, attempts: 0, lanes: [] })
        assert.equal(net.seen.length, 0)
    })

    test("providers come and go by replace", async () => {
        const { router, net } = live([])
        router.replace({ providers: [keyed("a", { k1: "s1" })] })
        assert.equal(await answerOne(net, router.chat(ask())), "s1")
        router.replace({ providers: [] })
        await assert.rejects(router.chat(ask()), failsAs("no_candidate", /holds no provider/))
        assert.equal(router.stats().succeeded, 1)
    })

    test("createRouter still refuses an empty pool, and has no replace", () => {
        assert.throws(() => createRouter({ providers: [] }), failsAs("config", /no providers/))
        assert.equal("replace" in createRouter({ providers: [keyed("a", { k1: "s1" })] }), false)
    })
})

describe("replace", () => {
    test("adds a key, removes a key and changes a secret for the calls that follow", async () => {
        const { router, net } = live([keyed("a", { k1: "s1" })])
        router.replace({ providers: [keyed("a", { k1: "s1", k2: "s2" })] })
        const used = [await answerOne(net, router.chat(ask())), await answerOne(net, router.chat(ask()))]
        assert.deepEqual(used.sort(), ["s1", "s2"])
        router.replace({ providers: [keyed("a", { k2: "s2b" })] })
        assert.equal(await answerOne(net, router.chat(ask())), "s2b")
        assert.deepEqual(router.catalog().providers.map((entry) => entry.id), ["a"])
    })

    test("an invalid pool throws, and what it still names keeps working", async () => {
        const { router, net } = live([keyed("a", { k1: "s1" })])
        const before = router.catalog()
        assert.throws(() => {
            router.replace({ providers: [keyed("a", { k1: "s1" }), keyed("b/c", { k1: "x" })] })
        }, failsAs("config", /without "\/"/))
        assert.throws(() => {
            router.replace({ providers: [keyed("a", { k1: "s1" })], profiles: { p: { model: "m1", timeoutMs: -1 } } })
        }, failsAs("config"))
        assert.deepEqual(router.catalog(), before)
        assert.equal(await answerOne(net, router.chat(ask())), "s1")
    })

    test("the last key of a provider can always be taken out, whatever still names it", async () => {
        const [a, b] = [keyed("a", { k1: "s1" }), keyed("b", { k1: "s2" }, [{ id: "m2" }])]
        const profiles = {
            both: { candidates: [{ provider: "a", model: "m1" }, { provider: "b", model: "m2" }] },
            first: { model: "m1", fallbacks: ["m2"] },
            only: { model: "m1", pinned: true },
            strict: { model: "m1", fallbacks: ["m2"], allowFallback: false },
            tier: { candidates: [{ model: "m1" }, { model: "m2" }], allowFallback: false },
            kept: { model: "m2", providers: ["a", "b"] },
            bound: { candidates: [{ model: "m1" }], providers: ["a"] },
        }
        const defaults = { model: "m1" }
        const { router, net } = live([a, b], { profiles, defaults })
        assert.equal(await answerOne(net, router.chat(ask(), { profile: "only" })), "s1")
        for (const gone of [[{ ...a, keys: [] }, b], [b]]) {
            router.replace({ providers: [a, b], profiles, defaults })
            router.replace({ providers: gone, profiles, defaults })
            assert.deepEqual(router.catalog().providers.map((entry) => entry.id), ["b"])
            for (const profile of ["both", "first", "kept"]) assert.equal(await answerOne(net, router.chat(ask(), { profile })), "s2")
            for (const profile of ["only", "bound", "strict", "tier"]) await assert.rejects(router.chat(ask(), { profile }), failsAs("no_candidate", new RegExp(profile, "u")))
        }
        // What the defaults forbid, a profile that says nothing is kept from too.
        router.replace({ providers: [b], profiles, defaults: { ...defaults, allowFallback: false } })
        await assert.rejects(router.chat(ask(), { profile: "first" }), failsAs("no_candidate", /first/))
        // The defaults keep their limits when the model they name is gone, and a provider they are kept to never widens.
        router.replace({ providers: [b], profiles, defaults: { ...defaults, providers: ["a"] } })
        await assert.rejects(router.chat(ask("hi", "m2")), failsAs("no_candidate"))
        router.replace({ providers: [a, b], profiles, defaults })
        assert.equal(await answerOne(net, router.chat(ask(), { profile: "only" })), "s1")
    })

    test("a source that changes its own arrays changes nothing until it replaces", async () => {
        const provider = keyed("a", { k1: "s1" })
        const keys = [...provider.keys]
        const { router, net } = live([{ ...provider, keys }])
        keys.length = 0
        assert.equal(await answerOne(net, router.chat(ask())), "s1")
    })

    test("a blacklist stays while alias and secret are unchanged, is lifted by a new secret, and events come once", async () => {
        const { router, net } = live([keyed("a", { k1: "s1" })])
        const disabled = record(router, "key-disabled")
        const restored = record(router, "key-restored")
        const first = router.chat(ask())
        const second = router.chat(ask())
        const held = [await net.next(), await net.next()]
        for (const request of held) request.answer(401)
        await assert.rejects(first, failsAs("auth"))
        await assert.rejects(second, failsAs("auth"))
        assert.equal(disabled.length, 1)
        router.replace({ providers: [keyed("a", { k1: "s1" })] })
        await assert.rejects(router.chat(ask()), failsAs("auth"))
        assert.equal(net.seen.length, 2)
        assert.equal(disabled.length, 1)
        router.replace({ providers: [keyed("a", { k1: "s1b" })] })
        assert.equal(await answerOne(net, router.chat(ask())), "s1b")
        assert.equal(restored.length, 1)
    })

    test("a key removed and put back with the same secret stays out", async () => {
        const { router, net } = live([keyed("a", { k1: "s1", k2: "s2" })], { defaults: { maxAttempts: 1 } })
        const call = router.chat(ask())
        const held = await net.next()
        held.answer(401)
        await assert.rejects(call)
        router.replace({ providers: [keyed("a", { k2: "s2" })] })
        router.replace({ providers: [keyed("a", { k1: "s1", k2: "s2" })] })
        const health = await router.health()
        assert.equal(health.providers[0]?.keys.find((key) => `s${key.alias.slice(1)}` === held.key)?.disabled, true)
    })

    test("reset() lifts a blacklist after a replace", async () => {
        const { router, net } = live([keyed("a", { k1: "s1" })])
        const call = router.chat(ask())
        ;(await net.next()).answer(401)
        await assert.rejects(call)
        router.replace({ providers: [keyed("a", { k1: "s1" })] })
        await router.reset({ provider: "a" })
        assert.equal(await answerOne(net, router.chat(ask())), "s1")
    })

    test("a key taken out by a replace gives no key-disabled, also when its request then fails", async () => {
        const { router, net } = live([keyed("a", { k1: "s1" })])
        const disabled = record(router, "key-disabled")
        const call = router.chat(ask())
        const held = await net.next()
        router.replace({ providers: [keyed("a", { k2: "s2" })] })
        assert.equal(disabled.length, 0)
        held.answer(401)
        await assert.rejects(call)
        assert.equal(disabled.length, 0)
    })

    test("a refusal of a secret the pool no longer has does not disable the new one", async () => {
        const { router, net } = live([keyed("a", { k1: "s1" })])
        const disabled = record(router, "key-disabled")
        const call = router.chat(ask())
        const held = await net.next()
        router.replace({ providers: [keyed("a", { k1: "s1b" })] })
        held.answer(401)
        ;(await net.next()).answer()
        assert.equal((await call).routing.attempts, 2)
        assert.equal(net.seen[1]?.key, "s1b")
        assert.equal(disabled.length, 0)
    })
})

describe("replace with a call in flight", () => {
    test("the request already sent finishes and is counted, though its key has gone", async () => {
        const { router, net } = live([keyed("a", { k1: "s1" })])
        const call = router.chat(ask())
        const held = await net.next()
        router.replace({ providers: [] })
        held.answer()
        assert.equal((await call).routing.key, "k1")
        assert.equal(router.stats().succeeded, 1)
        assert.equal(router.stats().lanes[0]?.successes, 1)
    })

    test("a later attempt takes the changed secret", async () => {
        const { router, net } = live([keyed("a", { k1: "s1", k2: "s2" })])
        const call = router.chat(ask())
        const held = await net.next()
        router.replace({ providers: [keyed("a", { k1: "s1b", k2: "s2b" })] })
        held.answer(429)
        const again = await net.next()
        again.answer()
        await call
        assert.equal(again.key, held.key === "s1" ? "s2b" : "s1b")
    })

    test("a later attempt never takes a removed key, nor a lane added later: no lane left is no_candidate", async () => {
        const { router, net } = live([keyed("a", { k1: "s1", k2: "s2" })])
        const call = router.chat(ask())
        const held = await net.next()
        router.replace({ providers: [keyed("a", { k3: "s3" }), keyed("b", { k1: "sb" })] })
        held.answer(429)
        await assert.rejects(call, failsAs("no_candidate", /no key this call could use is in the pool/))
        assert.equal(net.seen.length, 1)
    })

    test("a stream not yet read picks from the pool as it is when read", async () => {
        const { router, net } = live([keyed("a", { k1: "s1" })])
        const stream = router.stream(ask())
        router.replace({ providers: [keyed("a", { k2: "s2" })] })
        await assert.rejects(drain(stream), failsAs("no_candidate"))
        assert.equal(net.seen.length, 0)
    })

    test("a call waiting for capacity wakes when its key is removed", async (t) => {
        still(t)
        const { router, net } = live([keyed("a", { k1: "s1" }, [{ id: "m1" }], { maxConcurrency: 1 })])
        const first = router.chat(ask())
        const held = await net.next()
        const waiting = assert.rejects(router.chat(ask()), failsAs("no_candidate"))
        await flush()
        router.replace({ providers: [keyed("a", { k2: "s2" }, [{ id: "m1" }], { maxConcurrency: 1 })] })
        await waiting
        held.answer()
        await first
        assert.equal(net.seen.length, 1)
    })

    test("a call waiting for capacity wakes and sends the changed secret when the cap is raised", async (t) => {
        still(t)
        const { router, net } = live([keyed("a", { k1: "s1" }, [{ id: "m1" }], { maxConcurrency: 1 })])
        const first = router.chat(ask())
        const held = await net.next()
        const second = router.chat(ask())
        await flush()
        assert.equal(net.seen.length, 1)
        router.replace({ providers: [keyed("a", { k1: "s1b" }, [{ id: "m1" }], { maxConcurrency: 2 })] })
        const woken = await net.next()
        assert.equal(woken.key, "s1b")
        woken.answer()
        held.answer()
        await Promise.all([first, second])
    })

    test("concurrency is not exceeded across a replace, and the release after it frees the right hold", async (t) => {
        still(t)
        const pool = (): ProviderConfig[] => [keyed("a", { k1: "s1" }, [{ id: "m1" }], { maxConcurrency: 1 })]
        const { router, net } = live(pool())
        const first = router.chat(ask())
        const held = await net.next()
        router.replace({ providers: pool() })
        const second = router.chat(ask())
        await flush()
        assert.equal(net.seen.length, 1)
        assert.equal((await router.health()).providers[0]?.inflight, 1)
        held.answer()
        await first
        ;(await net.next()).answer()
        await second
        assert.equal((await router.health()).providers[0]?.inflight, 0)
    })
})

describe("names the live pool has not got right now", () => {
    const profiles = { chat: { model: "m1" } }
    const withM1 = [keyed("a", { k1: "s1" }, [{ id: "m1" }, { id: "e1", capabilities: ["embeddings"] }])]
    const without = [keyed("b", { k1: "s2" }, [{ id: "other", capabilities: ["chat", "streaming", "embeddings"] }])]

    test("an absent profile or model is no_candidate and is named, for chat, stream and embeddings", async () => {
        const { router } = live(without)
        const profile = failsAs("no_candidate", /profile "chat"/)
        const model = failsAs("no_candidate", /model "m1"/)
        await assert.rejects(router.chat({ messages: [] }, { profile: "chat" }), profile)
        assert.throws(() => router.stream({ messages: [] }, { profile: "chat" }), profile)
        await assert.rejects(router.embeddings({ input: "x" }, { profile: "chat" }), profile)
        await assert.rejects(router.chat(ask()), model)
        assert.throws(() => router.stream(ask()), model)
        await assert.rejects(router.embeddings({ model: "m1", input: "x" }), model)
        await assert.rejects(router.chat(ask("hi", "other"), { policy: { fallbacks: ["m1"] } }), model)
        await assert.rejects(router.chat(ask("hi", "other"), { policy: { providers: ["a"] } }), failsAs("no_candidate", /provider "a"/))
        await assert.rejects(router.chat({ messages: [] }, { policy: { candidates: [{ model: "m1" }] } }), model)
    })

    test("a profile comes back after a replace", async () => {
        const { router, net } = live(without)
        await assert.rejects(router.chat({ messages: [] }, { profile: "chat" }), failsAs("no_candidate"))
        router.replace({ providers: withM1, profiles })
        assert.equal(await answerOne(net, router.chat({ messages: [] }, { profile: "chat" })), "s1")
    })

    test("a call that is wrong in itself stays a config error, as every refusal of createRouter does", async () => {
        const pinned: Record<string, ModelPolicy> = { one: { model: "m1", pinned: true } }
        const { router } = live(withM1, { profiles: pinned })
        const fixed = createRouter({ providers: withM1, profiles: pinned })
        for (const each of [router, fixed]) await assert.rejects(each.chat({ messages: [] }), failsAs("config", /no model/))
        const other = { profile: "one", policy: { model: "gone" } }
        await assert.rejects(router.chat({ messages: [] }, other), failsAs("config", /pinned/))
        await assert.rejects(fixed.chat({ messages: [] }, other), failsAs("config"))
        await assert.rejects(fixed.chat({ messages: [] }, { profile: "gone" }), failsAs("config"))
        await assert.rejects(fixed.chat(ask("hi", "gone")), failsAs("config"))
    })
})
