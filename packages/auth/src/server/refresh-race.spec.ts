import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { AUTH_ERROR_CODES } from "../contracts/index.ts"
import type { AccessGrant } from "../contracts/index.ts"
import { testAuthOptions } from "../testing/index.ts"
import { RefreshCookie } from "./cookie.ts"
import { AuthDoors } from "./doors.ts"
import { AuthError } from "./errors.ts"
import type { AuthFlows } from "./flows.ts"
import type { HttpExchange } from "./http.ts"
import { digestOf } from "./primitives.ts"
import { AuthSessions, DEFAULT_REUSE_GRACE_MS, RACED_SUCCESSORS_MAX, REFRESH_REUSE_EVENT } from "./sessions.ts"
import { AuthTokens } from "./tokens.ts"

/** One write a response made to the cookies. */
interface Write {
    readonly kind: "set" | "clear"
    readonly value: string
}

/** The refresh door of a browser that signed in once; every tab sends the cookie it left with. */
const browser = async () => {
    const options = testAuthOptions()
    const events: string[] = []
    const sessions = new AuthSessions({
        options,
        tokens: new AuthTokens(options),
        clock: options.clock,
        ids: options.ids ?? { next: () => "x" },
        logger: { warn: (event) => events.push(event) },
    })
    options.accounts.set({ id: "user-1", email: "a@example.test", disabled: false })
    const doors = new AuthDoors({ flows: {} as AuthFlows, sessions, cookie: new RefreshCookie(options.cookie), returnOrigin: "https://app.example.test" })
    const first = await sessions.start({ userId: "user-1", email: "a@example.test" }, { userAgent: "agent", ip: "203.0.113.9" })
    const refresh = async (sent: string): Promise<{ grant: AccessGrant; writes: Write[] }> => {
        const writes: Write[] = []
        const exchange: HttpExchange = {
            req: { headers: { host: "api.example.test", cookie: `${options.cookie.name}=${sent}` } },
            res: {
                cookie: (_name, value) => writes.push({ kind: "set", value }),
                clearCookie: () => writes.push({ kind: "clear", value: "" }),
                once: () => undefined,
            },
        }
        return { grant: await doors.refresh(exchange), writes }
    }
    /** The tokens the session holds beyond the one the sign-in issued. */
    const successors = (): number => [...options.sessions.tokens.values()].filter((row) => row.tokenHash !== digestOf(first.cookieToken)).length
    return { options, sessions, events, first, refresh, successors }
}

const refusal = (code: string) => (error: unknown) => error instanceof AuthError && error.code === code

describe("many tabs refreshing one cookie at once", () => {
    for (const tabs of [5, 20]) {
        it(`answers all ${String(tabs)}, keeps the session, and sets the cookie only with a successor`, async () => {
            const { options, events, first, refresh, successors } = await browser()
            const answers = await Promise.all(Array.from({ length: tabs }, () => refresh(first.cookieToken)))
            assert.equal(options.sessions.sessions.size, 1, "the session stays open")
            assert.deepEqual(events, [], "no reuse is logged")
            for (const { grant } of answers) {
                assert.ok(grant.accessToken !== "" && grant.expiresIn === 900)
                assert.deepEqual(Object.keys(grant), ["accessToken", "expiresIn", "expiresAt", "user"], "one shape of body")
            }
            assert.equal(successors(), 1 + RACED_SUCCESSORS_MAX)
            const set = answers.flatMap(({ writes }) => writes.filter((write) => write.kind === "set"))
            assert.equal(set.length, successors(), "one Set-Cookie per successor")
            assert.ok(set.every((write) => write.value !== first.cookieToken), "the spent token is never written back")
            const without = answers.filter(({ writes }) => !writes.some((write) => write.kind === "set"))
            assert.equal(without.length, tabs - successors())
            assert.ok(without.every(({ writes }) => writes.length === 0), "an answer without a successor clears nothing either")
            for (const write of set) await refresh(write.value)
            assert.equal(options.sessions.sessions.size, 1, "every cookie the browser may have kept refreshes")
        })
    }

    it("still ends the session when the spent token comes back after the window", async () => {
        const { options, events, first, refresh } = await browser()
        await Promise.all(Array.from({ length: 8 }, () => refresh(first.cookieToken)))
        options.clock.advance(DEFAULT_REUSE_GRACE_MS + 1)
        await assert.rejects(refresh(first.cookieToken), refusal(AUTH_ERROR_CODES.RefreshReused))
        assert.equal(options.sessions.sessions.size, 0)
        assert.equal(options.sessions.tokens.size, 0)
        assert.deepEqual(events, [REFRESH_REUSE_EVENT])
    })

    for (const standing of [{ id: "user-1", email: "a@example.test", disabled: true }, undefined]) {
        it(`refuses a ${standing === undefined ? "gone" : "disabled"} account at the cap, and ends the session`, async () => {
            const { options, first, refresh } = await browser()
            await Promise.all(Array.from({ length: 1 + RACED_SUCCESSORS_MAX }, () => refresh(first.cookieToken)))
            if (standing === undefined) options.accounts.accounts.clear()
            else options.accounts.set(standing)
            await assert.rejects(refresh(first.cookieToken), refusal(AUTH_ERROR_CODES.AccountDisabled))
            assert.equal(options.sessions.sessions.size, 0)
        })
    }
})
