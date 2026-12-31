/**
 * Twin tests for the identity law (`be-auth-jwt-own-jwks` `BE_AUTH_JWT_OWN_JWKS`, `be-auth-refresh-cookie` `BE_AUTH_REFRESH_COOKIE`) and the infrastructure rows
 * it leans on (`be-auth-passport-owner` `BE_AUTH_PASSPORT_OWNER`, judged by `infra-import-owner`).
 *
 *   node --test src/auth/auth-passport.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import tsParser from "@typescript-eslint/parser"
import { canonRuleTester } from "../../fixtures/rule-tester.ts"
import { at, fixtureHfs } from "../../fixtures/tester.ts"
import { refreshTokenCookieOnly, rules } from "./auth-passport.ts"

const tester = canonRuleTester({
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module" },
    settings: { starci: { hfs: fixtureHfs() } },
})

const PASSPORT = at("src/modules/integrations/passport/passport.kit.ts")
const DOMAIN = at("src/modules/domain/order/order.service.ts")
const ANSWER = at("src/features/api/session/transport/graphql/session.types.ts")

test("the law publishes its rule under its name", () => {
    assert.equal(rules["refresh-token-cookie-only"], refreshTokenCookieOnly)
})

test("refresh-token-cookie-only: the refresh token is never a body field and no app file names its cookie", () => {
    tester.run("refresh-token-cookie-only", refreshTokenCookieOnly, {
        valid: [
            // the token a provider hands an app is no field of our API
            { filename: DOMAIN, code: `export const answered = { access_token: "a", refresh_token: "r" }` },
            { filename: DOMAIN, code: `export const body = { accessToken: "x" }; export const set = (r: { cookie(n: string, v: string): void }) => r.cookie("locale", "vi")` },
        ],
        invalid: [
            { filename: ANSWER, code: `export const body = { refreshToken: "x" }`, errors: [{ messageId: "field" }] },
            { filename: ANSWER, code: `export interface Session { readonly refresh_token: string }`, errors: [{ messageId: "field" }] },
            { filename: ANSWER, code: `export class Out { refreshToken = "" }`, errors: [{ messageId: "field" }] },
            { filename: DOMAIN, code: `export const set = (r: { cookie(n: string, v: string): void }) => r.cookie("refresh_token", "v")`, errors: [{ messageId: "cookie" }] },
            { filename: PASSPORT, code: `export const clear = (r: { clearCookie(n: string): void }) => r.clearCookie("app_refresh")`, errors: [{ messageId: "cookie" }] },
        ],
    })
})
