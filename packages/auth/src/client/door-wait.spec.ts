import assert from "node:assert/strict"
import { beforeEach, describe, it } from "node:test"
import { createAuthClient } from "./auth-client.ts"
import type { AuthClientOptions } from "./auth-client.ts"
import { createDoorWait, OWN_PAUSE_MAX_MS, TOLD_WAIT_MAX_MS } from "./door-wait.ts"

const START = Date.UTC(2027, 0, 1)

const grant = { accessToken: "a.b.c", expiresIn: 900, expiresAt: "2027-01-01T00:15:00.000Z", user: { id: "user-1", email: "a@example.test" } }

/** What a door answers: a status with its `Retry-After`, or a refused connection. */
type Reply = { readonly status: number; readonly retryAfter?: string } | "refused"

const page = new EventTarget()
Object.assign(globalThis, { addEventListener: page.addEventListener.bind(page) })

/** A client on a clock of its own: a pause between two tries moves that clock, as a real one would. */
const build = (extra: Partial<AuthClientOptions> = {}) => {
    const world = { nowMs: START, refresh: { status: 200 } as Reply, logout: { status: 200 } as Reply, sent: [] as string[], slept: [] as number[] }
    const client = createAuthClient({
        apiOrigin: "https://api.example.test",
        fetch: (input) => {
            const door = (input instanceof Request ? input.url : String(input)).split("/").at(-1) ?? ""
            world.sent.push(door)
            const replies: Record<string, Reply> = { refresh: world.refresh, logout: world.logout }
            const reply = replies[door] ?? { status: 200 }
            if (reply === "refused") return Promise.reject(new TypeError("fetch failed"))
            const headers: Record<string, string> = reply.retryAfter === undefined ? {} : { "retry-after": reply.retryAfter }
            return Promise.resolve(new Response(JSON.stringify(reply.status === 200 ? grant : {}), { status: reply.status, headers }))
        },
        now: () => world.nowMs,
        sleep: (ms) => {
            world.slept.push(ms)
            world.nowMs += ms
            return Promise.resolve()
        },
        ...extra,
    })
    /** Asks for a token `times` times now, one call after the other, and answers what was sent meanwhile. */
    const ask = async (times = 5): Promise<string[]> => {
        world.sent.length = 0
        for (let call = 0; call < times; call += 1) {
            assert.equal(await client.renew(), undefined)
            assert.equal(await client.accessToken(), undefined)
        }
        return [...world.sent]
    }
    return { world, client, ask }
}

/** A client that signed in and whose sign-out met `logout`. */
const leaving = async (logout: Reply) => {
    const built = build()
    await built.client.signIn({})
    built.world.logout = logout
    assert.equal(await built.client.signOut(), "pending")
    return built
}

const online = async (): Promise<void> => {
    page.dispatchEvent(new Event("online"))
    await new Promise((resolve) => {
        setImmediate(resolve)
    })
}

const pending = { status: "signed-out", user: null, signOutPending: true }

describe("the wait of one door", () => {
    let nowMs = START
    const wait = () => createDoorWait(() => nowMs, 400)
    beforeEach(() => {
        nowMs = START
    })

    for (const [name, header, ms] of [
        ["seconds", "60", 60_000],
        ["an HTTP date", new Date(START + 45_000).toUTCString(), 45_000],
        ["more than the bound", "86400", TOLD_WAIT_MAX_MS],
        ["a date beyond the bound", new Date(START + 86_400_000).toUTCString(), TOLD_WAIT_MAX_MS],
        ["a date that has passed", new Date(START - 60_000).toUTCString(), 0],
        ["nothing readable", "soon", 0],
        ["no header", null, 0],
    ] as const) {
        it(`reads ${name}`, () => {
            const door = wait()
            door.hear(429, header)
            assert.equal(door.toldMs(), ms)
        })
    }

    it("takes a time only from a 429 and a 503", () => {
        const told = [200, 401, 429, 500, 503].filter((status) => {
            const door = wait()
            door.hear(status, "60")
            return door.isHeld()
        })
        assert.deepEqual(told, [429, 503])
    })

    it("doubles its own pause up to the longest, and starts small again after an answer", () => {
        const door = wait()
        const pauseMs = (): number => {
            door.giveUp()
            const from = nowMs
            while (door.isHeld()) nowMs += 100
            return nowMs - from
        }
        assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(pauseMs), [400, 800, 1600, 3200, 6400, 12_800, 25_600, OWN_PAUSE_MAX_MS, OWN_PAUSE_MAX_MS])
        door.clear()
        assert.equal(pauseMs(), 400)
    })

    it("ends when the clock of the device is set back", () => {
        const door = wait()
        door.hear(429, "60")
        nowMs -= 3_600_000
        assert.equal(door.isHeld(), false)
    })
})

describe("a refresh door that is busy", () => {
    it("is left alone for the told time, whoever asks, and asked once after it", async () => {
        const { world, client, ask } = build({ retryAttempts: 1 })
        world.refresh = { status: 429, retryAfter: "60" }
        assert.deepEqual(await ask(), ["refresh"])
        assert.deepEqual(client.getSnapshot(), { status: "loading", user: null, unreachable: true })
        world.nowMs += 59_999
        assert.deepEqual(await ask(), [])
        world.nowMs += 1
        assert.deepEqual(await ask(), ["refresh"])
    })

    it("is left alone for a growing pause when no time is told", async () => {
        for (const reply of [{ status: 429 }, { status: 503 }, { status: 500, retryAfter: "60" }, "refused"] as const) {
            const { world, ask } = build({ retryAttempts: 1 })
            world.refresh = reply
            assert.deepEqual(await ask(), ["refresh"])
            world.nowMs += 399
            assert.deepEqual(await ask(), [])
            world.nowMs += 1
            assert.deepEqual(await ask(), ["refresh"])
            world.nowMs += 799
            assert.deepEqual(await ask(), [])
            world.nowMs += 1
            assert.deepEqual(await ask(), ["refresh"])
        }
    })

    it("pauses too when the server says zero seconds and goes on refusing", async () => {
        const { world, ask } = build({ retryAttempts: 1 })
        world.refresh = { status: 429, retryAfter: "0" }
        assert.deepEqual(await ask(), ["refresh"])
    })

    it("waits a short told time out between its tries, and gives up at once on a long one", async () => {
        const short = build()
        short.world.refresh = { status: 429, retryAfter: "2" }
        assert.equal((await short.ask()).length, 4)
        assert.deepEqual(short.world.slept, [2000, 2000, 2000])
        const long = build()
        long.world.refresh = { status: 503, retryAfter: "4" }
        assert.equal((await long.ask()).length, 1)
        assert.deepEqual(long.world.slept, [])
    })

    it("keeps a signed-in person signed in, and clears the mark on the grant after the wait", async () => {
        const { world, client } = build()
        await client.signIn({})
        world.refresh = { status: 429, retryAfter: "60" }
        await client.renew()
        world.sent.length = 0
        assert.equal(await client.renew(), undefined)
        assert.equal(client.peek(), "a.b.c")
        assert.deepEqual([client.getSnapshot().status, client.getSnapshot().unreachable], ["signed-in", true])
        world.refresh = { status: 200 }
        world.nowMs += 60_000
        assert.equal(await client.renew(), "a.b.c")
        assert.equal(client.getSnapshot().unreachable, undefined)
        assert.equal(await client.renew(), "a.b.c")
        assert.deepEqual(world.sent, ["refresh", "refresh"])
    })

    it("is asked again once the browser is online, unless it told a time", async () => {
        const { world, ask } = build({ retryAttempts: 1 })
        world.refresh = "refused"
        await ask()
        await online()
        assert.deepEqual(await ask(), ["refresh"])
        world.nowMs += 400
        world.refresh = { status: 429, retryAfter: "60" }
        await ask()
        await online()
        assert.deepEqual(await ask(), [])
    })

    it("does not hold a sign-in back, and the grant ends the wait", async () => {
        const { world, client, ask } = build({ retryAttempts: 1 })
        world.refresh = { status: 429, retryAfter: "60" }
        await ask()
        assert.equal((await client.signIn({})).success, true)
        world.sent.length = 0
        await client.renew()
        assert.deepEqual(world.sent, ["refresh"])
    })
})

describe("a logout door that is busy while a sign-out waits", () => {
    it("is left alone for the told time, and the sign-out ends after it", async () => {
        const { world, client, ask } = await leaving({ status: 429, retryAfter: "60" })
        assert.deepEqual(await ask(), [])
        assert.deepEqual(client.getSnapshot(), pending)
        world.nowMs += 60_000
        world.logout = { status: 200 }
        assert.equal(await client.renew(), undefined)
        assert.deepEqual(world.sent, ["logout"])
        assert.deepEqual(client.getSnapshot(), { status: "signed-out", user: null })
    })

    it("is left alone for a growing pause when no time is told", async () => {
        for (const reply of [{ status: 429 }, { status: 500 }, "refused"] as const) {
            const { world, client, ask } = await leaving(reply)
            assert.deepEqual(await ask(), [])
            world.nowMs += 400
            assert.deepEqual(await ask(), ["logout"])
            world.nowMs += 799
            assert.deepEqual(await ask(), [])
            world.nowMs += 1
            assert.deepEqual(await ask(), ["logout"])
            assert.deepEqual(client.getSnapshot(), pending)
        }
    })

    it("is asked when the browser is online, unless it told a time", async () => {
        const paused = await leaving("refused")
        paused.world.sent.length = 0
        await online()
        assert.deepEqual(paused.world.sent, ["logout"])
        const told = await leaving({ status: 429, retryAfter: "60" })
        told.world.sent.length = 0
        await online()
        assert.deepEqual(told.world.sent, [])
    })

    it("is asked by a sign-in and a sign-out by hand within the pause", async () => {
        const { world, client } = await leaving({ status: 429 })
        world.sent.length = 0
        assert.equal(await client.signOut(), "pending")
        assert.deepEqual(world.sent, ["logout"])
        world.logout = { status: 200 }
        assert.equal((await client.signIn({})).success, true)
        assert.deepEqual(world.sent, ["logout", "logout", "login"])
    })

    it("is not asked by hand within the told time", async () => {
        const { world, client } = await leaving({ status: 429, retryAfter: "60" })
        world.sent.length = 0
        assert.deepEqual(await client.signIn({}), { success: false, message: "unavailable", error: "sign-out-pending" })
        assert.equal(await client.signOut(), "pending")
        assert.deepEqual(world.sent, [])
        world.nowMs += 60_000
        world.logout = { status: 200 }
        assert.equal((await client.signIn({})).success, true)
        assert.deepEqual(world.sent, ["logout", "login"])
    })

    it("is asked at once for the next session", async () => {
        const { world, client } = await leaving({ status: 429, retryAfter: "60" })
        client.keep(grant)
        world.sent.length = 0
        world.logout = { status: 200 }
        assert.equal(await client.signOut(), "ended")
        assert.deepEqual(world.sent, ["logout"])
    })
})
