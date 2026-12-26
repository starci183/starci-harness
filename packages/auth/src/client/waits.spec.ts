import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { createAuthClient } from "./auth-client.ts"

const LIMIT = 200

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

const grant = { accessToken: "t", expiresIn: 1, user: { id: "p", email: "p@example.test" } }

const later = (ms: number): Promise<void> =>
    new Promise((resolve) => {
        setTimeout(resolve, ms)
    })

const within = (work: Promise<unknown>, ms: number): Promise<boolean> => Promise.race([work.then(() => true), later(ms).then(() => false)])

/** A tab whose doors answer only what `answered` names; every other request is taken and never answered until it is cut. */
const tab = (answered: readonly string[] = [], sends: string[] = [], name = "tab") => {
    const fetcher: typeof fetch = (input, init) => {
        const address = input instanceof Request ? input.url : String(input)
        const door = address.slice(address.lastIndexOf("/") + 1)
        sends.push(`${name}:${door}`)
        if (answered.includes(door)) return Promise.resolve(json(200, grant))
        return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
                reject(new Error("aborted"))
            })
        })
    }
    return createAuthClient({ apiOrigin: "https://api.example.test", fetch: fetcher, refreshTimeoutMs: LIMIT, retryBaseMs: 1 })
}

describe("a back end that takes a request and never answers", () => {
    it("ends a sign-out, so a refresh and a sign-in after it still go", async () => {
        const client = tab(["login", "refresh"])
        await client.signIn({})
        const leaving = client.signOut()
        assert.equal(await within(leaving, LIMIT * 4), true)
        assert.equal(await within(client.renew(), LIMIT * 4), true)
        assert.equal(await within(client.signIn({}), LIMIT * 4), true)
    })

    it("ends a sign-in as unavailable", async () => {
        const outcome = await tab().signIn({})
        assert.equal(outcome.message, "unavailable")
    })

    it("does not queue the second send of one tab behind the first send of another", async () => {
        const sends: string[] = []
        void tab([], sends, "a").renew()
        void tab([], sends, "b").renew()
        await later(LIMIT * 1.5)
        assert.deepEqual([...sends].sort(), ["a:refresh", "a:refresh", "b:refresh", "b:refresh"])
        await later(LIMIT * 2)
    })

    it("lets a sign-in through while other tabs wait", async () => {
        const waiting = ["a", "b", "c"].map(() => createAuthClient({ apiOrigin: "https://api.example.test", refreshTimeoutMs: 60_000, fetch: (_input, init) => new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
                reject(new Error("aborted"))
            })
        }) }))
        for (const client of waiting) void client.renew()
        await later(20)
        assert.equal(await within(tab(["login"]).signIn({}), 3000), true)
        for (const client of waiting) client.drop()
    })
})
