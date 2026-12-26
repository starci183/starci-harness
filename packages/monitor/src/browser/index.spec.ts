import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { parseEnvelope } from "@sentry/core"
import type { Event } from "@sentry/core"
import { reportBrowserError, startBrowserMonitor } from "./index.ts"
import { createBrowserCapture } from "./errors.ts"
import type { BrowserMonitorConfig } from "./index.ts"
import { openPage } from "../../test/fixtures/page.ts"

const CONFIG: BrowserMonitorConfig = { app: "shop", web: "web", env: "test", version: "1.2.3", commit: "abc", dsn: "https://key@errors.example.com/7", vitals: { url: "https://api.example.com/monitor/vitals", pages: ["/orders/[id]"] } }

const eventOf = (init: RequestInit): Event => {
    assert.ok(typeof init.body === "string")
    return parseEnvelope(init.body)[1][0][1] as Event
}

describe("startBrowserMonitor", () => {
    it("does nothing on a server", () => {
        assert.doesNotThrow(() => { startBrowserMonitor(CONFIG) })
        assert.doesNotThrow(() => { reportBrowserError(new Error("x"), { event: "a.b" }) })
    })

    it("keeps an early error until the settings are there, and tells each fault with its page", async () => {
        const page = openPage("/orders/7")
        const settings: { config?: BrowserMonitorConfig } = {}
        startBrowserMonitor(() => settings.config)
        const early = new TypeError("early, for lan@example.com")
        page.fire("error", { error: early })
        page.fire("error", { error: null })
        await sleep(50)
        assert.equal(page.requests.length, 0)
        settings.config = CONFIG
        page.fire("load")
        await sleep(300)
        page.fire("unhandledrejection", { reason: new RangeError("late") })
        page.fire("unhandledrejection", { reason: Object.assign(new Error("away"), { name: "AbortError" }) })
        reportBrowserError(early, { event: "orders.page-failed" })
        reportBrowserError(new Error("api answered 502"), { event: "api.failed", correlationId: "req-9" })
        reportBrowserError(Object.assign(new Error("told by the server"), { digest: "42" }), { event: "orders.page-failed" })
        await sleep(100)
        const events = page.requests.map(({ init }) => eventOf(init))
        assert.deepEqual(events.map((event) => event.exception?.values?.[0]?.value), ["early, for [email]", "late", "api answered 502"])
        assert.deepEqual(events[2]?.tags, { commit: "abc", source: "browser", web: "web", page: "/orders/[id]", event: "api.failed", correlation_id: "req-9" })
        for (const { init } of page.requests) {
            assert.equal(init.credentials, "omit")
            assert.equal(init.referrerPolicy, "no-referrer")
            assert.ok(typeof init.body === "string" && !init.body.includes("/orders/7"))
        }
    })
})

describe("createBrowserCapture", () => {
    it("leaves out a refusal of the back end, and sends its failure", async (t) => {
        const sent: RequestInit[] = []
        t.mock.method(globalThis, "fetch", (_input: unknown, init: RequestInit) => { sent.push(init); return Promise.resolve(new Response(null, { status: 200 })) })
        const capture = createBrowserCapture(CONFIG)
        // what a GraphQL client and its HTTP link throw when nobody catches them: the message is the back end's own sentence
        capture(Object.assign(new Error("Lan already has an order"), { name: "CombinedGraphQLErrors" }), {}, "/")
        capture(Object.assign(new Error("you may not see this"), { name: "ServerError", statusCode: 403 }), {}, "/")
        capture(Object.assign(new Error("the server answered 502"), { name: "ServerError", statusCode: 502 }), {}, "/")
        const refusal = Object.assign(new Error("Lan has no access"), { name: "CombinedGraphQLErrors" })
        capture(new Error("the page could not load", { cause: refusal }), {}, "/")
        await sleep(100)
        // a fault of the page that holds a refusal is sent without it
        assert.deepEqual(sent.map((init) => eventOf(init).exception?.values?.map((value) => value.value)), [["the server answered 502"], ["the page could not load"]])
    })
})
