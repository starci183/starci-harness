import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { AiRouterError } from "../src/errors.ts"
import { followPool } from "../src/follow.ts"
import { createLiveRouter } from "../src/router.ts"
import type { LivePool, LiveRouter, ProviderConfig } from "../src/types.ts"
import { controlledSource, flush, gate, keyed } from "./fixtures/live-helpers.ts"
import { ask } from "./helpers.ts"

const CUT = /; the pool stays, without the keys the new one does not name$/
const WHOLE = /; the pool stays as it was$/

/** The second row a person typed wrong: the pool can be read and is refused. */
const badRow = (): ProviderConfig => keyed("b", { k1: "sb" }, [{ id: "mb" }], { baseUrl: "not a url" })

const profiles = { chat: { model: "m1" }, other: { model: "mb" } }

function live(providers: readonly ProviderConfig[]): { net: ReturnType<typeof gate>; router: LiveRouter } {
    const net = gate()
    return { net, router: createLiveRouter({ providers, profiles, fetch: net.fetch }) }
}

const two = (): ProviderConfig[] => [keyed("a", { k1: "leaked", k2: "s2" }), keyed("b", { k1: "sb" }, [{ id: "mb" }])]

/** Refuses the replace, and checks what the refusal says. */
function refused(router: LiveRouter, pool: LivePool, ending: RegExp): void {
    assert.throws(
        () => {
            router.replace(pool)
        },
        (error: unknown) => {
            assert.ok(error instanceof AiRouterError)
            assert.equal(error.errorClass, "config")
            assert.match(error.message, ending)
            assert.doesNotMatch(error.message, /leaked/)
            return true
        },
    )
}

async function keysUsed(router: LiveRouter, net: ReturnType<typeof gate>, calls: number): Promise<string[]> {
    const used: string[] = []
    for (let at = 0; at < calls; at++) {
        const work = router.chat(ask())
        const held = await net.next()
        used.push(held.key)
        held.answer()
        await work
    }
    return [...new Set(used)].sort()
}

const noCandidate = (error: unknown): boolean => error instanceof AiRouterError && error.errorClass === "no_candidate"

describe("a refused replace takes out what the new pool does not name", () => {
    test("a leaked key goes while another row has a bad URL, and the rest stays as it was", async () => {
        const { router, net } = live(two())
        const before = router.catalog()
        refused(router, { providers: [keyed("a", { k2: "s2-new" }), badRow()], profiles }, CUT)
        assert.deepEqual(await keysUsed(router, net, 3), ["s2"])
        assert.deepEqual(router.catalog(), before)
        assert.ok(net.seen.every((held) => held.url.startsWith("https://a.test/")))
    })

    test("an alias still named keeps its old secret and address", async () => {
        const { router, net } = live([keyed("a", { k1: "old" })])
        refused(router, { providers: [keyed("a", { k1: "new" }, [{ id: "m1" }], { baseUrl: "https://elsewhere.test/v1", weight: -1 })] }, CUT)
        assert.deepEqual(await keysUsed(router, net, 1), ["old"])
        assert.match(net.seen[0]?.url ?? "", /^https:\/\/a\.test\//)
    })

    test("the last key of a provider goes the same way, with the profile that names it", async () => {
        for (const gone of [[badRow()], [keyed("a", {}), badRow()]]) {
            const { router, net } = live(two())
            refused(router, { providers: gone, profiles }, CUT)
            assert.deepEqual(router.catalog().providers.map((entry) => entry.id), ["b"])
            assert.deepEqual(router.catalog().profiles.map((entry) => entry.name), ["other"])
            await assert.rejects(router.chat({ messages: [] }, { profile: "chat" }), noCandidate)
            assert.equal(net.seen.length, 0)
        }
    })

    test("a local provider named without a key stays", () => {
        const router = createLiveRouter({ providers: [{ id: "l", kind: "local", baseUrl: "http://127.0.0.1:1/v1", keys: [], models: [{ id: "m" }] }] })
        refused(router, { providers: [{ id: "l", kind: "local", keys: [], models: [] }] }, CUT)
        assert.deepEqual(router.catalog().providers.map((entry) => entry.id), ["l"])
    })

    test("a provider whose keys cannot be read keeps them, and the others are still cut", () => {
        const router = createLiveRouter({ providers: two() })
        refused(router, { providers: [{ id: "a", keys: undefined as never, models: [] }] }, CUT)
        assert.deepEqual(router.catalog().providers.map((entry) => entry.id), ["a"])
    })

    test("an answer that cannot be read leaves the old pool whole", async () => {
        const { router, net } = live(two())
        refused(router, undefined as never, WHOLE)
        refused(router, {} as never, WHOLE)
        refused(router, { providers: "none" as never }, WHOLE)
        assert.deepEqual(await keysUsed(router, net, 2), ["leaked", "s2"])
    })

    test("a call in flight sees it as any other replace", async () => {
        const { router, net } = live([keyed("a", { k1: "leaked" })])
        const call = router.chat(ask())
        const held = await net.next()
        refused(router, { providers: [badRow()] }, CUT)
        held.answer(429)
        await assert.rejects(call, noCandidate)
        assert.equal(net.seen.length, 1)
    })

    test("through followPool the message of onError says what happened", async () => {
        const router = createLiveRouter({ providers: [] })
        const control = controlledSource()
        const errors: Error[] = []
        followPool(router, control.source, (error) => errors.push(error as Error))
        control.reads[0]?.resolve({ providers: two() })
        await flush()
        control.changed()
        control.reads[1]?.resolve({ providers: [keyed("a", { k2: "s2" }), badRow()] })
        await flush()
        assert.match(errors[0]?.message ?? "", CUT)
        assert.doesNotMatch(errors[0]?.message ?? "", /leaked/)
        assert.deepEqual((await router.health()).providers.flatMap((entry) => entry.keys.map((key) => `${entry.id}/${key.alias}`)), ["a/k2", "b/k1"])
        control.changed()
        control.reads[2]?.resolve(null as never)
        await flush()
        assert.match(errors[1]?.message ?? "", WHOLE)
    })
})
