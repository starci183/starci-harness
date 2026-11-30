import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { AUTH_ERROR_CODES } from "../../contracts/index.ts"
import { AuthError } from "../errors.ts"
import { GITHUB_ENDPOINTS, GITHUB_SCOPES, githubProfileOf } from "./github.ts"

describe("githubProfileOf (what the app learns from GitHub)", () => {
    it("takes the numeric account id as the subject, never the login, and the primary address GitHub has verified", () => {
        const profile = githubProfileOf({
            user: { id: 1, login: "octo", name: "Octo Cat", email: "public@example.test", avatar_url: "https://avatars.test/1" },
            emails: [
                { email: "other@example.test", primary: false, verified: true },
                { email: "primary@example.test", primary: true, verified: true },
            ],
        })
        assert.deepEqual(profile, { provider: "github", subject: "1", email: "primary@example.test", emailVerified: true, name: "Octo Cat", picture: "https://avatars.test/1" })
        assert.deepEqual(githubProfileOf({ user: { id: 2, login: "anon", name: "" }, emails: [{ email: "p@example.test", primary: true, verified: true }] }), {
            provider: "github",
            subject: "2",
            email: "p@example.test",
            emailVerified: true,
            name: "anon",
            picture: null,
        })
    })

    it("refuses an account without a verified primary address: an unverified primary, a verified secondary, the public profile address, no list", () => {
        const rejected = (error: unknown) => error instanceof AuthError && error.code === AUTH_ERROR_CODES.ProviderRejected
        const user = { id: 3, login: "x", email: "public@example.test" }
        for (const emails of [
            [{ email: "primary@example.test", primary: true, verified: false }, { email: "other@example.test", primary: false, verified: true }],
            [{ email: "", primary: true, verified: true }, "junk"],
            [],
            undefined,
            { email: "primary@example.test", primary: true, verified: true },
        ]) {
            assert.throws(() => githubProfileOf({ user, emails }), rejected, JSON.stringify(emails))
        }
    })

    it("refuses an answer without a positive integer account id", () => {
        for (const user of [undefined, null, [], { login: "x" }, { id: "1" }, { id: 0 }, { id: 1.5 }, { id: Number.MAX_SAFE_INTEGER + 1 }]) {
            assert.throws(() => githubProfileOf({ user, emails: [{ email: "p@example.test", primary: true, verified: true }] }), (error: unknown) => error instanceof AuthError && error.code === AUTH_ERROR_CODES.ProviderRejected, JSON.stringify(user))
        }
    })

    it("speaks to github.com and its REST API with the profile and address scopes only", () => {
        assert.deepEqual(Object.values(GITHUB_ENDPOINTS).map((url) => new URL(url).origin), ["https://github.com", "https://github.com", "https://api.github.com", "https://api.github.com"])
        assert.deepEqual(GITHUB_SCOPES, ["read:user", "user:email"])
    })
})
