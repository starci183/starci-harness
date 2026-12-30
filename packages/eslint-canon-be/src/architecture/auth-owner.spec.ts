/**
 * Twin tests for the sign-in owner law (`be-auth-passport-owner` `BE_AUTH_PASSPORT_OWNER`, judged by `infra-import-owner`) over the one
 * package `@starci/auth`: `integrations/keycloak` may import `@starci/auth/oidc`, its issuer presets and the shared contracts and
 * doubles; `integrations/passport` may import `@starci/auth` and `@starci/auth/server`; any other file is refused; `jose` is refused
 * everywhere.
 *
 *   node --test src/architecture/auth-owner.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { fixtureHfs } from "../../fixtures/typed/tester.ts"

test("the slot manifest gives each entry of @starci/auth to its glue, and jose to nobody", () => {
    const table = fixtureHfs().ruleParams.infraOwners
    assert.deepEqual(table["@starci/auth"], ["integrations/passport"])
    assert.deepEqual(table["@starci/auth/server"], ["integrations/passport"])
    assert.deepEqual(table["@starci/auth/oidc"], ["integrations/keycloak"])
    assert.deepEqual(table["@starci/auth/contracts"], ["integrations/passport", "integrations/keycloak"])
    assert.deepEqual(table["@starci/auth/testing"], ["integrations/passport", "integrations/keycloak"])
    assert.deepEqual(table.jose, [])
    assert.deepEqual(table["passport-oauth2"], [])
})
