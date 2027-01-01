import assert from "node:assert/strict"
import { beforeEach, describe, it } from "node:test"
import { createAuthClient } from "./auth-client.ts"

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
const grant = { accessToken: "t-ada", expiresIn: 900, expiresAt: "2026-01-01T00:15:00.000Z", user: { id: "ada", email: "ada@example.test" } }
const tick = (): Promise<void> =>
    new Promise((resolve) => {
        setTimeout(resolve, 5)
    })

/** The browser the clients run in: one storage and one cookie jar for all tabs, and the events a tab hears. */
const items = new Map<string, string>()
const jar = new Map<string, string>()
const page = new EventTarget()
Object.assign(globalThis, {
    addEventListener: page.addEventListener.bind(page),
    localStorage: {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => {
            items.set(key, value)
            page.dispatchEvent(Object.assign(new Event("storage"), { key }))
        },
        removeItem: (key: string) => {
            items.delete(key)
            page.dispatchEvent(Object.assign(new Event("storage"), { key }))
        },
    },
    document: {
        set cookie(line: string) {
            const [pair = "", ...rest] = line.split("; ")
            const [name = "", value = ""] = pair.split("=")
            if (rest.includes("Max-Age=0")) jar.delete(name)
            else jar.set(name, value)
        },
    },
})

/** A back end that holds one live session until its logout door is answered. */
let worlds = 0
const backEnd = () => {
    const origin = `https://api${String((worlds += 1))}.example.test`
    const world = { away: false, logout: 200, live: true, nowMs: 1_000_000, asked: [] as string[] }
    const fetcher: typeof fetch = (input) => {
        const door = (input instanceof Request ? input.url : String(input)).split("/").at(-1) ?? ""
        world.asked.push(door)
        if (world.away) return Promise.reject(new TypeError("fetch failed"))
        if (door === "logout") {
            if (world.logout === 200) world.live = false
            return Promise.resolve(json(world.logout, {}))
        }
        if (door === "login") world.live = true
        return Promise.resolve(world.live ? json(200, grant) : json(401, { code: "no-session" }))
    }
    const tab = () => createAuthClient({ apiOrigin: origin, fetch: fetcher, now: () => world.nowMs, sleep: () => Promise.resolve() })
    const signedIn = async () => {
        const client = tab()
        await client.signIn({ email: "ada", password: "x" })
        world.asked.length = 0
        return client
    }
    return { world, tab, signedIn }
}

const stateOf = (client: ReturnType<typeof createAuthClient>): string => {
    const snapshot = client.getSnapshot()
    return `${snapshot.status}${snapshot.signOutPending === true ? "+pending" : ""}`
}

describe("a sign-out the server never heard", () => {
    beforeEach(() => {
        items.clear()
        jar.clear()
    })

    it("says so", async () => {
        const { world, signedIn } = backEnd()
        const client = await signedIn()
        world.away = true
        assert.equal(await client.signOut(), "pending")
        assert.equal(stateOf(client), "signed-out+pending")
    })

    it("does not come back on a reload, and no refresh is sent", async () => {
        const { world, tab, signedIn } = backEnd()
        const client = await signedIn()
        world.away = true
        await client.signOut()
        world.asked.length = 0
        const reloaded = tab()
        assert.equal(await reloaded.accessToken(), undefined)
        assert.equal(stateOf(reloaded), "signed-out+pending")
        assert.deepEqual(world.asked, ["logout"])
    })

    it("is finished before anything else once the server answers", async () => {
        const { world, tab, signedIn } = backEnd()
        const client = await signedIn()
        world.away = true
        await client.signOut()
        world.away = false
        world.asked.length = 0
        const reloaded = tab()
        assert.equal(await reloaded.accessToken(), undefined)
        assert.deepEqual(world.asked, ["logout"])
        assert.equal(world.live, false)
        assert.equal(stateOf(reloaded), "signed-out")
        assert.equal(items.size + jar.size, 0)
    })

    it("is finished when the browser is online again", async () => {
        const { world, signedIn } = backEnd()
        const client = await signedIn()
        world.away = true
        await client.signOut()
        world.away = false
        page.dispatchEvent(new Event("online"))
        await tick()
        assert.equal(world.live, false)
        assert.equal(stateOf(client), "signed-out")
    })

    it("counts a busy server as not heard, and a refused session as ended", async () => {
        const { world, signedIn } = backEnd()
        const client = await signedIn()
        world.logout = 503
        assert.equal(await client.signOut(), "pending")
        world.logout = 401
        world.nowMs += 400
        await client.renew()
        assert.equal(stateOf(client), "signed-out")
    })

    it("lets a new sign-in through only after the old session is ended", async () => {
        const { world, signedIn } = backEnd()
        const client = await signedIn()
        world.logout = 503
        await client.signOut()
        world.asked.length = 0
        const refused = await client.signIn({ email: "ada", password: "x" })
        assert.equal(refused.success, false)
        assert.deepEqual(world.asked, ["logout"])
        world.logout = 200
        world.asked.length = 0
        assert.equal((await client.signIn({ email: "ada", password: "x" })).success, true)
        assert.deepEqual(world.asked, ["logout", "login"])
        assert.equal(stateOf(client), "signed-in")
    })

    it("is followed by the other tabs and sent by one of them", async () => {
        const { world, tab, signedIn } = backEnd()
        const one = await signedIn()
        const two = tab()
        await two.accessToken()
        world.away = true
        await one.signOut()
        assert.equal(stateOf(two), "signed-out+pending")
        assert.equal(two.peek(), undefined)
        world.away = false
        world.asked.length = 0
        await Promise.all([one.renew(), two.renew()])
        assert.deepEqual(world.asked, ["logout"])
        assert.equal(stateOf(one), "signed-out")
        assert.equal(stateOf(two), "signed-out")
    })

    it("keeps the server's own check from showing the account", async () => {
        const { world, tab, signedIn } = backEnd()
        const client = await signedIn()
        world.away = true
        await client.signOut()
        world.away = false
        const header = [...jar].map(([name, value]) => `${name}=${value}`).join("; ")
        const checked = await tab().checkSession(`refresh=abc; ${header}`)
        assert.equal(checked.success, false)
    })
})
