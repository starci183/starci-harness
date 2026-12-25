import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import { parseEnvelope } from "@sentry/core"
import type { Event } from "@sentry/core"
import { reportRequestError, startNextMonitor } from "./index.ts"

const bodies: string[] = []
const real = globalThis.fetch

before(() => {
    globalThis.fetch = (_url, init) => {
        assert.ok(typeof init?.body === "string")
        bodies.push(init.body)
        return Promise.resolve(new Response("{}", { status: 200 }))
    }
})
after(() => { globalThis.fetch = real })

const REQUEST = { headers: { "x-request-id": "req-1", cookie: "sid=secret" }, path: "/orders/7?mail=lan@example.com" }
const ROUTE = { routePath: "/orders/[id]", routerKind: "App Router" }

describe("the server of a Next app", () => {
    it("does nothing before it is started", () => {
        reportRequestError(new Error("early"), REQUEST, ROUTE)
        assert.equal(bodies.length, 0)
    })

    it("sends an error with the template of its route, and no redirect", () => {
        startNextMonitor({ app: "shop", web: "web", env: "test", version: "1.2.3", commit: "abc", dsn: "https://key@errors.example.com/7" })
        reportRequestError(Object.assign(new Error("go"), { digest: "NEXT_REDIRECT;replace;/x;307;" }), REQUEST, ROUTE)
        reportRequestError(Object.assign(new Error("no order for lan@example.com"), { digest: "123" }), REQUEST, ROUTE)
        assert.equal(bodies.length, 1)
        const event = parseEnvelope(bodies[0] ?? "")[1][0][1] as Event
        assert.equal(event.release, "shop@1.2.3")
        assert.equal(event.exception?.values?.[0]?.value, "no order for [email]")
        assert.deepEqual(event.tags, { commit: "abc", source: "next", web: "web", route: "/orders/[id]", correlation_id: "req-1" })
        for (const secret of ["secret", "lan@example.com", "/orders/7"]) assert.ok(!bodies[0]?.includes(secret))
    })
})
