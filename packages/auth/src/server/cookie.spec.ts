import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { CookieWrite, HttpRequest, HttpResponse } from "./http.ts"
import { refreshCookieName } from "../contracts/index.ts"
import { RefreshCookie } from "./cookie.ts"
import type { SessionTokens } from "./ports.ts"

const tokens: SessionTokens = {
    accessToken: "a",
    accessExpiresAt: "2026-01-01T00:15:00.000Z",
    accessExpiresIn: 900,
    cookieToken: "refresh-value",
    refreshMaxAgeSeconds: 100,
    user: { id: "u", email: "e@example.test" },
}

const from = (host?: string | string[]): HttpRequest => ({ headers: host === undefined ? {} : { host } })

const recorder = () => {
    const calls: { kind: "set" | "clear"; name: string; value?: string; options: Partial<CookieWrite> }[] = []
    const response: HttpResponse = {
        cookie: (name, value, options) => calls.push({ kind: "set", name, value, options }),
        clearCookie: (name, options) => calls.push({ kind: "clear", name, options }),
        once: () => undefined,
    }
    return { calls, response }
}

describe("RefreshCookie flags", () => {
    it("writes httpOnly, Secure, SameSite=Lax on the root path with the lifetime of the session, and clears the legacy path first", () => {
        const { calls, response } = recorder()
        new RefreshCookie({ name: "app_refresh" }).issue(response, tokens, from("api.example.test"))
        assert.deepEqual(calls, [
            { kind: "clear", name: "app_refresh", options: { httpOnly: true, secure: true, sameSite: "lax", path: "/auth" } },
            { kind: "set", name: "app_refresh", value: "refresh-value", options: { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 100_000 } },
        ])
    })

    it("carries the configured path, legacy paths and SameSite on every write and clear, the live copy on the configured domain", () => {
        const { calls, response } = recorder()
        const cookie = new RefreshCookie({ name: "r", domain: "example.test", path: "/auth/refresh", legacyPaths: ["/", "/old"], sameSite: "strict" })
        cookie.issue(response, tokens, from("api.example.test"))
        cookie.clear(response, from("api.example.test"))
        assert.equal(calls.length, 5 + 1 + 6)
        for (const call of calls) {
            assert.equal(call.options.httpOnly, true)
            assert.equal(call.options.secure, true)
            assert.equal(call.options.sameSite, "strict")
        }
        const set = calls.filter((call) => call.kind === "set")
        assert.deepEqual(set.map((call) => [call.options.path, call.options.domain]), [["/auth/refresh", "example.test"]])
    })

    it("clears the root path and the legacy path", () => {
        const { calls, response } = recorder()
        new RefreshCookie({ name: "r" }).clear(response, from())
        assert.deepEqual(calls.map((call) => call.options.path), ["/", "/auth"])
    })
})

describe("RefreshCookie domain by request host", () => {
    const cookie = new RefreshCookie({ name: "r", domains: ["starci.org", "local.starci.org", "example.test"], domain: "fallback.test" })
    const domains = (request: HttpRequest) => {
        const { calls, response } = recorder()
        cookie.issue(response, tokens, request)
        return calls.filter((call) => call.kind === "set").map((call) => call.options.domain ?? "host-only")
    }

    it("keeps localhost host-only when no domain is configured", () => {
        const { calls, response } = recorder()
        const plain = new RefreshCookie({ name: "r", domains: ["starci.org"] })
        plain.issue(response, tokens, from("localhost:3000"))
        plain.clear(response, from("localhost"))
        assert.ok(calls.every((call) => !("domain" in call.options)))
    })

    it("sets the listed domain a tunnel host falls under, the longest that fits, without its port", () => {
        assert.deepEqual(domains(from("app-local.starci.org")), ["starci.org"])
        assert.deepEqual(domains(from("api.local.starci.org:443")), ["local.starci.org"])
        assert.deepEqual(domains(from(["EXAMPLE.test:8080"])), ["example.test"])
    })

    it("falls back to the configured domain for an unlisted host, and for no host", () => {
        assert.deepEqual(domains(from("evilstarci.org")), ["fallback.test"])
        assert.deepEqual(domains(from()), ["fallback.test"])
    })
})

describe("RefreshCookie stale copies", () => {
    const variant = (call: { options: Partial<CookieWrite> }) => `${call.options.domain ?? "host-only"} ${call.options.path ?? "-"}`

    it("clears every other copy a host may keep before it sets the live one, so a copy from an earlier deployment never shadows it", () => {
        const { calls, response } = recorder()
        new RefreshCookie({ name: "r", domain: "example.test" }).issue(response, tokens, from("api.example.test"))
        assert.deepEqual(
            calls.map((call) => `${call.kind} ${variant(call)}`),
            ["clear example.test /auth", "clear host-only /", "clear host-only /auth", "set example.test /"],
        )
    })

    it("clears every copy on sign-out or a refused cookie: each domain the host may hold it on, each path", () => {
        const { calls, response } = recorder()
        new RefreshCookie({ name: "r", domains: ["starci.org", "local.starci.org"], domain: "fallback.test" }).clear(response, from("api.local.starci.org"))
        assert.deepEqual(calls.map(variant), [
            "local.starci.org /",
            "local.starci.org /auth",
            "host-only /",
            "host-only /auth",
            "fallback.test /",
            "fallback.test /auth",
            "starci.org /",
            "starci.org /auth",
        ])
    })
})

describe("RefreshCookie reading", () => {
    const cookie = new RefreshCookie({ name: "r" })

    it("reads its own cookie from a Cookie header, even one of several or a repeated header", () => {
        assert.equal(cookie.read({ headers: { cookie: "a=1; r=token-1; b=2" } }), "token-1")
        assert.equal(cookie.read({ headers: { cookie: ["a=1", "r=token-2"] } }), "token-2")
        assert.equal(cookie.read({ headers: { cookie: "other=1" } }), "")
        assert.equal(cookie.read({ headers: {} }), "")
    })

    it("bounds the user agent and reports the caller address", () => {
        assert.deepEqual(cookie.deviceOf({ headers: { "user-agent": "x".repeat(900) }, ip: "198.51.100.1" }), { userAgent: "x".repeat(512), ip: "198.51.100.1" })
        assert.deepEqual(cookie.deviceOf({ headers: {} }), { userAgent: null, ip: null })
        assert.equal(cookie.deviceOf({ headers: { "user-agent": ["first", "second"] } }).userAgent, "first")
    })
})

describe("RefreshCookie per web port", () => {
    const sent: HttpRequest = { headers: { host: "127.0.0.1:4000", cookie: "r=shared; r_3000=mine; r_3001=other" } }
    const names = (webOrigin: string) => {
        const { calls, response } = recorder()
        const cookie = new RefreshCookie({ name: "r", portOf: webOrigin })
        cookie.issue(response, tokens, from("127.0.0.1:4000"))
        cookie.clear(response, from("127.0.0.1:4000"))
        return [...new Set(calls.map((call) => call.name))]
    }

    it("reads, sets and clears only the cookie of the web origin's port, so two local stacks keep a session each", () => {
        assert.equal(new RefreshCookie({ name: "r", portOf: "http://127.0.0.1:3000" }).read(sent), "mine")
        assert.equal(new RefreshCookie({ name: "r", portOf: "http://127.0.0.1:3001/" }).read(sent), "other")
        assert.deepEqual(names("http://127.0.0.1:3000"), ["r_3000"])
    })

    it("keeps the name for a web origin without an explicit port, the default ones written out included", () => {
        for (const origin of ["https://app.example.test", "https://app.example.test:443", "http://app.example.test:80", "http://localhost"]) {
            assert.deepEqual(names(origin), ["r"], origin)
        }
        assert.equal(refreshCookieName("r", "https://app.example.test:8443"), "r_8443")
    })

    it("keeps the name when the option is not asked for", () => {
        assert.equal(new RefreshCookie({ name: "r" }).read(sent), "shared")
    })

    it("refuses a web origin that is no address", () => {
        assert.throws(() => new RefreshCookie({ name: "r", portOf: "app.example.test" }), TypeError)
    })
})
