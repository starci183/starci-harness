import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { FakeClock, FakeOidcIssuer } from "../../testing/index.ts"
import { createOidcClient } from "./oidc-client.ts"
import type { OidcClientOptions } from "./oidc-client.ts"

const later = (ms: number): Promise<void> =>
    new Promise((resolve) => {
        setTimeout(resolve, ms)
    })

const settled = (work: Promise<unknown>, ms: number): Promise<boolean> => Promise.race([work.then(() => true), later(ms).then(() => false)])

/** A signed-in client whose next refresh can be held: the case releases it with the provider's answer or a refusal, or never does. */
const signedIn = async (options: Partial<OidcClientOptions> = {}) => {
    const clock = new FakeClock()
    const issuer = await FakeOidcIssuer.create({ clock, accessTtlSeconds: 300 })
    const navigations: string[] = []
    const held: { release: (refusal?: Response) => Promise<void> }[] = []
    let isHolding = false
    const client = createOidcClient({
        issuer: issuer.issuer,
        clientId: "test-client",
        redirectUri: "https://app.example.test/callback",
        navigate: (url) => navigations.push(url),
        now: () => clock.now().getTime(),
        sleep: () => Promise.resolve(),
        fetch: (input, init) => {
            const isRefresh = typeof init?.body === "string" && init.body.includes("grant_type=refresh_token")
            if (!isHolding || !isRefresh) return issuer.fetch(input, init)
            isHolding = false
            const answered = issuer.fetch(input, init)
            return new Promise<Response>((resolve, reject) => {
                init.signal?.addEventListener("abort", () => {
                    reject(new Error("aborted"))
                })
                held.push({
                    release: async (refusal) => {
                        resolve(refusal ?? (await answered))
                        await later(5)
                    },
                })
            })
        },
        ...options,
    })
    const enter = async (sub: string): Promise<void> => {
        await client.signIn()
        const outcome = await client.completeSignIn(issuer.authorize(navigations.at(-1) ?? "", { sub }))
        assert.equal(outcome.success, true)
    }
    await enter("first")
    isHolding = true
    const refreshing = client.renew()
    await later(5)
    const now = (): string => `${client.getSnapshot().status}:${String(client.getSnapshot().user?.id)}`
    return { client, held, enter, now, refreshing }
}

const refused = (): Response => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400, headers: { "content-type": "application/json" } })

describe("an OIDC refresh that answers late, or never", () => {
    it("does not sign back in after a sign-out", async () => {
        const { client, held, now, refreshing } = await signedIn()
        await client.signOut()
        await held[0]?.release()
        assert.equal(await refreshing, undefined)
        assert.equal(now(), "signed-out:undefined")
        assert.equal(client.peek(), undefined)
    })

    it("does not end a newer sign-in with its refusal", async () => {
        const { held, enter, now } = await signedIn()
        await enter("second")
        await held[0]?.release(refused())
        assert.equal(now(), "signed-in:second")
    })

    it("does not put the earlier grant in the place of a newer one", async () => {
        const { held, enter, now } = await signedIn()
        await enter("second")
        await held[0]?.release()
        assert.equal(now(), "signed-in:second")
    })

    it("is cut after the limit, so a request that waits for it goes on", async () => {
        const { refreshing } = await signedIn({ refreshTimeoutMs: 100 })
        assert.equal(await settled(refreshing, 1000), true)
    })

    it("does not keep a sign-out waiting on a provider that never answers", async () => {
        const client = createOidcClient({
            issuer: "https://issuer.example.test",
            clientId: "test-client",
            redirectUri: "https://app.example.test/callback",
            refreshTimeoutMs: 100,
            fetch: (_input, init) =>
                new Promise<Response>((_resolve, reject) => {
                    init?.signal?.addEventListener("abort", () => {
                        reject(new Error("aborted"))
                    })
                }),
        })
        assert.equal(await settled(client.signOut(), 1000), true)
    })
})
