import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { createAuthClient } from "./auth-client.ts"

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

const grantOf = (id: string) => ({ accessToken: `t-${id}`, expiresIn: 900, expiresAt: "2026-01-01T00:15:00.000Z", user: { id, email: `${id}@example.test` } })

const tick = (): Promise<void> =>
    new Promise((resolve) => {
        setTimeout(resolve, 5)
    })

interface Sent {
    readonly door: string
    readonly signal: AbortSignal | null | undefined
    readonly answer: (response: Response) => void
}

/** A back end answering by hand: every request waits until the case answers it. `isDeaf`: its fetch ignores the signal. */
const backEnd = (isDeaf = true) => {
    const sent: Sent[] = []
    const fetcher: typeof fetch = (input, init) =>
        new Promise<Response>((resolve, reject) => {
            const address = input instanceof Request ? input.url : String(input)
            sent.push({ door: address.slice(address.lastIndexOf("/") + 1), signal: init?.signal, answer: resolve })
            if (!isDeaf) init?.signal?.addEventListener("abort", () => {
                reject(new Error("aborted"))
            })
        })
    const client = createAuthClient({ apiOrigin: "https://api.example.test", fetch: fetcher, sleep: () => Promise.resolve() })
    const events: string[] = []
    client.subscribe((event, id) => events.push(`${event}:${String(id)}`))
    const of = (door: string): Sent[] => sent.filter((one) => one.door === door)
    const now = (): string => `${client.getSnapshot().status}:${String(client.getSnapshot().user?.id)}`
    const signIn = async (id: string): Promise<void> => {
        const entering = client.signIn({ email: id, password: "x" })
        await tick()
        of("login").at(-1)?.answer(json(200, grantOf(id)))
        await entering
    }
    return { client, events, of, now, signIn }
}

describe("the newest sign-in or sign-out stands", () => {
    it("over a later refusal of an older check", async () => {
        const { of, now, signIn, events } = backEnd()
        await tick()
        await signIn("new")
        of("refresh")[0]?.answer(json(401, { code: "no-session" }))
        await tick()
        assert.equal(now(), "signed-in:new")
        assert.deepEqual(events, ["SIGNED_IN:new"])
    })

    it("over a later grant of an older check", async () => {
        const { client, of, now, signIn } = backEnd()
        await tick()
        await signIn("new")
        of("refresh")[0]?.answer(json(200, grantOf("older")))
        await tick()
        assert.equal(now(), "signed-in:new")
        assert.equal(client.peek(), "t-new")
    })

    it("cuts the check in flight", async () => {
        const { of, signIn } = backEnd(false)
        await tick()
        await signIn("new")
        assert.equal(of("refresh")[0]?.signal?.aborted, true)
        assert.equal(of("refresh").length, 1)
    })

    it("and a refused sign-in leaves the check to be asked again", async () => {
        const { client, of, now } = backEnd(false)
        await tick()
        const entering = client.signIn({ email: "x", password: "wrong" })
        await tick()
        assert.equal(of("refresh").length, 1)
        of("login")[0]?.answer(json(401, { code: "bad-credentials" }))
        await entering
        await tick()
        of("refresh")[1]?.answer(json(200, grantOf("cookie")))
        await tick()
        assert.equal(now(), "signed-in:cookie")
    })

    it("after a sign-out", async () => {
        const { client, of, now } = backEnd()
        await tick()
        const leaving = client.signOut()
        await tick()
        of("logout")[0]?.answer(new Response(null, { status: 204 }))
        await leaving
        of("refresh")[0]?.answer(json(200, grantOf("older")))
        await tick()
        assert.equal(now(), "signed-out:undefined")
    })

    it("after the app keeps a grant", async () => {
        const { client, of, now } = backEnd()
        await tick()
        client.keep(grantOf("new"), "SIGNED_IN")
        of("refresh")[0]?.answer(json(200, grantOf("older")))
        await tick()
        assert.equal(now(), "signed-in:new")
    })
})

describe("turns that follow each other", () => {
    it("cuts the refresh for a sign-up too", async () => {
        const { client, of } = backEnd(false)
        await tick()
        const signingUp = client.send("signup", { email: "x" })
        await tick()
        assert.equal(of("refresh")[0]?.signal?.aborted, true)
        of("signup")[0]?.answer(json(202, {}))
        await signingUp
        await tick()
        of("refresh")[1]?.answer(json(401, { code: "no-session" }))
        await tick()
    })

    it("sends the second sign-in after the first, and the second one stands", async () => {
        const { client, of, now } = backEnd()
        await tick()
        const one = client.signIn({ email: "one" })
        const two = client.signIn({ email: "two" })
        await tick()
        assert.equal(of("login").length, 1)
        of("login")[0]?.answer(json(200, grantOf("one")))
        await one
        await tick()
        of("login")[1]?.answer(json(200, grantOf("two")))
        await two
        assert.equal(now(), "signed-in:two")
    })
})
