import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { AuthSessions, DEFAULT_REUSE_GRACE_MS } from "../server/sessions.ts"
import { AuthTokens } from "../server/tokens.ts"
import { testAuthOptions } from "../testing/index.ts"
import { createAuthClient, DEFAULT_REFRESH_TIMEOUT_MS, DEFAULT_SESSION_TIMEOUT_MS } from "./auth-client.ts"
import type { AuthClientOptions, AuthEvent } from "./auth-client.ts"

const LIMIT = 25

const grant = { accessToken: "a.b.c", expiresIn: 900, expiresAt: "2026-01-01T00:15:00.000Z", user: { id: "user-1", email: "a@example.test" } }

/** A request nobody answers: it ends only when the caller's signal cuts it, at once if it was cut before, as `fetch` does. */
const hang = (init: RequestInit | undefined): Promise<never> =>
    new Promise((_resolve, reject) => {
        const signal = init?.signal
        const cut = (): void => {
            reject(signal?.reason as Error)
        }
        if (signal?.aborted === true) cut()
        else signal?.addEventListener("abort", cut)
    })

const clientOf = (fetcher: typeof fetch, extra: Partial<AuthClientOptions> = {}) => {
    const client = createAuthClient({
        apiOrigin: "https://api.example.test",
        fetch: fetcher,
        refreshTimeoutMs: LIMIT,
        sessionTimeoutMs: LIMIT,
        sleep: () => Promise.resolve(),
        ...extra,
    })
    const events: AuthEvent[] = []
    return { client, events, listen: () => client.subscribe((event) => events.push(event)) }
}

/** Fails the case instead of hanging the run when a promise never settles. */
const within = async <T>(promise: Promise<T>, ms = 20_000): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
            reject(new Error(`still waiting after ${String(ms)} ms`))
        }, ms)
    })
    try {
        return await Promise.race([promise, late])
    } finally {
        clearTimeout(timer)
    }
}

const later = (ms: number): Promise<void> =>
    new Promise((resolve) => {
        setTimeout(resolve, ms)
    })

describe("a back end that never answers", () => {
    it("ends a refresh: two sends, then no token, and never a sign-out", async () => {
        let sends = 0
        const { client, events, listen } = clientOf((_input, init) => {
            sends += 1
            return hang(init)
        })
        listen()
        assert.equal(await within(client.renew()), undefined)
        await later(LIMIT)
        assert.equal(sends, 2)
        assert.equal(client.getSnapshot().unreachable, true)
        assert.deepEqual(events, [])
    })

    it("sends once more after a cut even when the app allows one try", async () => {
        let sends = 0
        const { client } = clientOf(
            (_input, init) => {
                sends += 1
                return sends === 1 ? hang(init) : Promise.resolve(new Response(JSON.stringify(grant), { status: 200 }))
            },
            { retryAttempts: 1 },
        )
        assert.equal(await within(client.renew()), "a.b.c")
        assert.equal(sends, 2)
    })

    it("hands the cut to the app's fetch as a rejection, as a refused connection", async () => {
        const seen: string[] = []
        const { client } = clientOf(async (_input, init) => {
            try {
                return await hang(init)
            } catch (error) {
                seen.push((error as Error).name)
                throw error
            }
        })
        await within(client.renew())
        assert.deepEqual(seen, ["TimeoutError", "TimeoutError"])
    })

    it("also ends an answer whose body never arrives", async () => {
        const { client, listen } = clientOf((_input, init) =>
            Promise.resolve(
                new Response(
                    new ReadableStream({
                        start: (controller) => {
                            init?.signal?.addEventListener("abort", () => {
                                controller.error(init.signal?.reason)
                            })
                        },
                    }),
                    { status: 200 },
                ),
            ),
        )
        listen()
        assert.equal(await within(client.renew()), undefined)
        assert.equal(client.getSnapshot().unreachable, true)
    })

    it("announces the person when a later refresh is answered", async () => {
        let answer = false
        let nowMs = 0
        const { client, events, listen } = clientOf(
            (_input, init) => (answer ? Promise.resolve(new Response(JSON.stringify(grant), { status: 200 })) : hang(init)),
            { now: () => nowMs },
        )
        listen()
        await within(client.renew())
        await later(LIMIT)
        answer = true
        nowMs += 400
        assert.equal(await within(client.renew()), "a.b.c")
        assert.equal(client.getSnapshot().status, "signed-in")
        assert.deepEqual(events, ["INITIAL_SESSION"])
    })

    it("ends the session read of a server as unavailable, not refused", async () => {
        const { client } = clientOf((_input, init) => hang(init))
        const outcome = await within(client.checkSession("s=1"))
        assert.equal(outcome.success, false)
        assert.deepEqual(outcome, { success: false, message: "unavailable", error: "transport" })
    })

    it("keeps the refresh limit inside the reuse grace window, and the session limit no longer", () => {
        const [session, refresh, grace]: number[] = [DEFAULT_SESSION_TIMEOUT_MS, DEFAULT_REFRESH_TIMEOUT_MS, DEFAULT_REUSE_GRACE_MS]
        assert.deepEqual([session, refresh, grace], [10_000, 20_000, 30_000])
    })
})

describe("what the limit must not do", () => {
    it("keeps an answer that arrived whole but late, when the app's fetch drops the signal", async () => {
        const { client } = clientOf(async () => {
            await later(LIMIT * 3)
            return new Response(JSON.stringify(grant), { status: 200 })
        })
        assert.equal(await within(client.renew()), "a.b.c")
    })

    for (const limit of [Number.POSITIVE_INFINITY, 2 ** 31, 0]) {
        it(`cuts nothing when the limit is ${String(limit)}`, async () => {
            const { client } = clientOf(
                async (_input, init) => {
                    await later(LIMIT)
                    init?.signal?.throwIfAborted()
                    return new Response(JSON.stringify(grant), { status: 200 })
                },
                { refreshTimeoutMs: limit },
            )
            assert.equal(await within(client.renew()), "a.b.c")
        })
    }

    it("tells the listeners of a later refusal after two cuts", async () => {
        let refuse = false
        let nowMs = 0
        const { client, events, listen } = clientOf((_input, init) => (refuse ? Promise.resolve(new Response("{}", { status: 401 })) : hang(init)), { now: () => nowMs })
        listen()
        await within(client.renew())
        refuse = true
        nowMs += 400
        await within(client.renew())
        assert.deepEqual(events, ["INITIAL_SESSION"])
        assert.equal(client.getSnapshot().status, "signed-out")
    })

    it("tells a listener nothing when a caller asks again at once", async () => {
        const { client, events, listen } = clientOf((_input, init) => hang(init))
        const again = client.renew().then(() => client.renew())
        listen()
        await within(again)
        assert.deepEqual(events, [])
        assert.equal(client.getSnapshot().status, "loading")
    })
})

describe("a refresh that rotated on the server and was cut before its answer arrived", () => {
    it("is followed by a send of the spent cookie that gets its own successor: one live session, both tabs keep working", async () => {
        const options = testAuthOptions()
        options.accounts.set({ id: "user-1", email: "a@example.test", disabled: false })
        const replays: string[] = []
        const sessions = new AuthSessions({
            options,
            tokens: new AuthTokens(options),
            clock: options.clock,
            ids: options.ids ?? { next: () => "x" },
            logger: { warn: (event) => replays.push(event) },
        })
        // the one cookie jar both tabs of a browser share
        let cookie = (await sessions.start({ userId: "user-1", email: "a@example.test" }, { userAgent: "agent", ip: "203.0.113.9" })).cookieToken
        let lost = true
        const browser: typeof fetch = async (_input, init) => {
            const rotated = await sessions.refresh(cookie)
            if (lost) {
                lost = false
                options.clock.advance(DEFAULT_REFRESH_TIMEOUT_MS)
                return hang(init)
            }
            cookie = rotated.cookieToken ?? cookie
            return new Response(JSON.stringify({ accessToken: rotated.accessToken, expiresIn: rotated.accessExpiresIn, user: rotated.user }), { status: 200 })
        }
        const first = clientOf(browser, { retryAttempts: 1 })
        const second = clientOf(browser, { retryAttempts: 1 })
        const spent = cookie
        assert.notEqual(await within(first.client.renew()), undefined)
        assert.notEqual(cookie, spent)
        options.clock.advance(DEFAULT_REUSE_GRACE_MS * 2)
        assert.notEqual(await within(second.client.renew()), undefined)
        assert.notEqual(await within(first.client.renew()), undefined)
        assert.equal(options.sessions.sessions.size, 1)
        assert.deepEqual(replays, [])
    })
})
