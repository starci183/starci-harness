import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { RefreshCookie } from "../server/cookie.ts"
import { AuthDoors } from "../server/doors.ts"
import type { AuthFlows } from "../server/flows.ts"
import type { HttpExchange } from "../server/http.ts"
import { AuthSessions } from "../server/sessions.ts"
import { AuthTokens } from "../server/tokens.ts"
import { testAuthOptions } from "../testing/index.ts"
import { createAuthClient } from "./auth-client.ts"

const COOKIE = "auth_refresh"
const device = { userAgent: "agent", ip: "203.0.113.9" }

const tick = (): Promise<void> =>
    new Promise((resolve) => {
        setTimeout(resolve, 5)
    })

/** One browser with its cookie jar in front of the real doors. A response writes its cookie when it arrives, as a browser does. */
const browser = async () => {
    const options = testAuthOptions()
    const sessions = new AuthSessions({ options, tokens: new AuthTokens(options), clock: options.clock, ids: options.ids ?? { next: () => "x" } })
    for (const id of ["old", "new"]) options.accounts.set({ id, email: `${id}@example.test`, disabled: false })
    let who = "new"
    const flows = { authenticateLocal: () => Promise.resolve({ userId: who, email: `${who}@example.test` }) } as unknown as AuthFlows
    const doors = new AuthDoors({ flows, sessions, cookie: new RefreshCookie(options.cookie), returnOrigin: "https://app.example.test" })
    let jar = (await sessions.start({ userId: "old", email: "old@example.test" }, device)).cookieToken

    // `sent` is the cookie the request left the browser with: what the jar holds later does not change it.
    const serve = async (door: string, sent: string): Promise<() => Response> => {
        const writes: (() => void)[] = []
        const exchange: HttpExchange = {
            req: { headers: { host: "api.example.test", ...(sent === "" ? {} : { cookie: `${COOKIE}=${sent}` }) }, ip: device.ip },
            res: {
                cookie: (_name, value) => writes.push(() => (jar = value)),
                clearCookie: (_name, flags) => (flags.path === "/" && flags.domain === undefined ? writes.push(() => (jar = "")) : 0),
                once: () => 0,
            },
        }
        let status = 200
        let body: unknown = null
        try {
            if (door === "login") body = await doors.login(exchange)
            else if (door === "logout") await doors.logout(exchange)
            else body = await doors.refresh(exchange)
        } catch {
            status = 401
        }
        return () => {
            for (const write of writes) write()
            return new Response(JSON.stringify(body), { status })
        }
    }

    /** A tab. Its refresh can be held: the case delivers it, and says whether the server answered it before or after. */
    const tab = () => {
        const held: { deliver: () => Promise<void> }[] = []
        let hold: "served" | "unserved" | undefined
        const fetcher: typeof fetch = (input, init) => {
            const address = input instanceof Request ? input.url : String(input)
            const door = address.slice(address.lastIndexOf("/") + 1)
            if (door !== "refresh" || hold === undefined) return serve(door, jar).then((arrive) => arrive())
            const sent = jar
            const served = hold === "served" ? serve(door, sent) : undefined
            return new Promise<Response>((resolve, reject) => {
                init?.signal?.addEventListener("abort", () => {
                    reject(new Error("aborted"))
                })
                held.push({
                    deliver: async () => {
                        const arrive = await (served ?? serve(door, sent))
                        // A cancelled request writes no cookie: the browser drops its response.
                        if (init?.signal?.aborted !== true) resolve(arrive())
                        await tick()
                    },
                })
            })
        }
        const client = createAuthClient({ apiOrigin: "https://api.example.test", fetch: fetcher, sleep: () => Promise.resolve() })
        return {
            client,
            held,
            holdRefresh: (how: "served" | "unserved") => {
                hold = how
            },
        }
    }

    /** Who the cookie in the jar belongs to after a reload. */
    const afterReload = async (): Promise<string> => {
        const reloaded = tab()
        await reloaded.client.renew()
        return reloaded.client.getSnapshot().user?.id ?? "nobody"
    }
    return { tab, afterReload, as: (id: string) => (who = id) }
}

describe("the cookie after many tabs refresh at once", () => {
    it("signs every tab in and still refreshes after a reload", async () => {
        const { tab, afterReload } = await browser()
        const tabs = Array.from({ length: 8 }, () => tab())
        const held = await Promise.all(tabs.map(({ client }) => client.renew()))
        assert.ok(held.every((token) => token !== undefined))
        assert.ok(tabs.every(({ client }) => client.getSnapshot().user?.id === "old"))
        assert.equal(await afterReload(), "old")
    })
})

describe("the cookie after a sign-in", () => {
    it("is the newest one in one tab", async () => {
        const { tab, afterReload } = await browser()
        const only = tab()
        only.holdRefresh("served")
        void only.client.renew()
        await tick()
        await only.client.signIn({})
        await only.held[0]?.deliver()
        assert.equal(await afterReload(), "new")
    })

    it("is never an older one, whatever order two tabs are answered in", async () => {
        const { tab, afterReload } = await browser()
        const first = tab()
        first.holdRefresh("served")
        void first.client.renew()
        await tick()
        const entering = tab().client.signIn({})
        await tick()
        await first.held[0]?.deliver()
        await entering
        assert.equal(await afterReload(), "new")
    })

    it("is never an older one when the back end reads an older request last", async () => {
        const { tab, afterReload } = await browser()
        const first = tab()
        first.holdRefresh("unserved")
        void first.client.renew()
        await tick()
        const entering = tab().client.signIn({})
        await tick()
        await first.held[0]?.deliver()
        await entering
        assert.equal(await afterReload(), "new")
    })

    it("is never an earlier person's in a browser with no lock: the sign-in ended that session", async (t) => {
        t.mock.getter(globalThis, "navigator", () => ({}) as Navigator)
        const { tab, afterReload } = await browser()
        const first = tab()
        first.holdRefresh("served")
        void first.client.renew()
        await tick()
        await tab().client.signIn({})
        await first.held[0]?.deliver()
        assert.notEqual(await afterReload(), "old")
    })

    it("is the second one's after two sign-ins", async () => {
        const { tab, afterReload, as } = await browser()
        const only = tab()
        as("old")
        const one = only.client.signIn({})
        const two = only.client.signIn({})
        await one
        as("new")
        await two
        assert.equal(only.client.getSnapshot().user?.id, "new")
        assert.equal(await afterReload(), "new")
    })
})
