/**
 * Twin tests for the mail owner law (`be-infra-owner` `BE_INFRA_OWNER`, judged by `infra-import-owner`): `nodemailer` is a dependency of
 * `@starci/mail` and no app file imports it, and the package is imported only by `integrations/mail`.
 *
 *   node --test src/architecture/mail-package.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { fixtureHfs } from "../../fixtures/typed/tester.ts"

test("the slot manifest gives the package to integrations/mail and nodemailer to nobody", () => {
    const table = fixtureHfs().ruleParams.infraOwners
    assert.deepEqual(table["@starci/mail"], ["integrations/mail"])
    assert.deepEqual(table.nodemailer, [])
})
