import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { createAuthClient } from "./auth-client.ts"
import type { AuthEvent } from "./auth-client.ts"

const grant = { accessToken: "a.b.c", expiresIn: 900, expiresAt: "2026-01-01T00:15:00.000Z", user: { id: "user-1", email: "a@example.test" } }

/** What the next call to the refresh door meets: an answer of this status, or a refused connection. */
type Reply = number | "refused" | "page"

const build = (first: Reply) => {
    let reply = first
    let sends = 0
    let nowMs = 1_000_000
    const client = createAuthClient({
        apiOrigin: "https://api.example.test",
        fetch: () => {
            sends += 1
            if (reply === "refused") return Promise.reject(new TypeError("fetch failed"))
            if (reply === "page") return Promise.resolve(new Response("<html>a portal</html>", { status: 200 }))
            return Promise.resolve(new Response(reply === 200 ? JSON.stringify(grant) : "{}", { status: reply }))
        },
        now: () => nowMs,
        sleep: () => Promise.resolve(),
    })
    const events: [AuthEvent, string | null][] = []
    let notices = 0
    return {
        client,
        events,
        sends: () => sends,
        notices: () => notices,
        /** What the door says from now on, once the client's pause after a failure is over. */
        answer: (next: Reply) => {
            nowMs += 30_000
            reply = next
        },
        listen: () => client.subscribe((event, id) => events.push([event, id])),
        watch: () =>
            client.watch(() => {
                notices += 1
            }),
    }
}

/** Lets the refresh a subscription started run to its end. */
const settled = async (client: ReturnType<typeof build>["client"]): Promise<void> => {
    await client.renew()
    await new Promise((resolve) => {
        setImmediate(resolve)
    })
}

const unreachable = { status: "loading", user: null, unreachable: true }

describe("a back end that could not be reached", () => {
    for (const [name, reply] of [["a refused connection", "refused"], ["a 500", 500], ["a 429", 429], ["a 404 of a proxy", 404], ["a page that is not a grant", "page"]] as const) {
        it(`signs nobody out after ${name}`, async () => {
            const { client, events, listen } = build(reply)
            listen()
            await settled(client)
            assert.deepEqual(client.getSnapshot(), unreachable)
            assert.deepEqual(events, [])
        })
    }

    for (const status of [401, 403]) {
        it(`signs out on a ${String(status)}, and says it once`, async () => {
            const { client, events, listen } = build(status)
            listen()
            await settled(client)
            assert.deepEqual(client.getSnapshot(), { status: "signed-out", user: null })
            assert.deepEqual(events, [["INITIAL_SESSION", null]])
        })
    }

    it("tells the waiting listeners when a later try is refused by the server", async () => {
        const { client, events, listen, answer } = build("refused")
        listen()
        await settled(client)
        answer(401)
        await client.renew()
        assert.deepEqual(client.getSnapshot(), { status: "signed-out", user: null })
        assert.deepEqual(events, [["INITIAL_SESSION", null]])
    })

    it("signs in from the same state when a later try is answered", async () => {
        const { client, events, listen, answer } = build("refused")
        listen()
        await settled(client)
        answer(200)
        await client.renew()
        assert.equal(client.getSnapshot().status, "signed-in")
        assert.equal(client.getSnapshot().unreachable, undefined)
        assert.deepEqual(events, [["INITIAL_SESSION", "user-1"]])
    })

    it("keeps a signed-in person signed in, marks the state, and clears it on the next answer", async () => {
        const { client, events, listen, answer } = build(200)
        listen()
        await settled(client)
        answer("refused")
        await client.renew()
        assert.equal(client.getSnapshot().status, "signed-in")
        assert.equal(client.getSnapshot().unreachable, true)
        assert.ok(!events.some(([event]) => event === "SIGNED_OUT"))
        answer(200)
        await client.renew()
        assert.equal(client.getSnapshot().unreachable, undefined)
    })

    it("tells a watcher once, and does not tell it again while the tries go on failing", async () => {
        const { client, watch, notices } = build("refused")
        watch()
        await settled(client)
        await client.renew()
        assert.equal(notices(), 1)
    })
})
