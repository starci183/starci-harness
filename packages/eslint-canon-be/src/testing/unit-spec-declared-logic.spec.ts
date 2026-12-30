// proves: BE_TEST_TOPOLOGY
/**
 * A slot may declare which of its own files carry logic (`logic` in the slot manifest). The spec beside a declared logic file
 * (`passport.kit.spec.ts` beside the declared `passport.kit.ts` of be.integrations.passport) is a legitimate unit spec for
 * `unit-test-colocated` (`be-test-topology`) and is held to the unit-spec form (`be-spec-quality`, `be-spec-form-all-roles`) like a logic-role spec; a spec beside a file that is neither
 * declared nor of a logic role stays a finding.
 *
 *   node --test src/testing/unit-spec-declared-logic.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { BE_DECLARATION, TYPED_ROOT, at, ruleTester } from "../../fixtures/typed/tester.ts"
import { appDeclaration } from "../../fixtures/app.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { unitRoleOfSpec } from "../lib/unit-spec.ts"
import { specBuildsWithTestingModule } from "./unit-spec.ts"

const PASSPORT = "src/modules/integrations/passport/"

test("the view gives the declared-logic spec its subject's part as an optional spec role", () => {
    const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, TYPED_ROOT)
    assert.deepEqual(unitRoleOfSpec(hfs, at(`${PASSPORT}passport.kit.spec.ts`)), { role: "kit", spec: "kit.spec", optional: true })
    assert.equal(unitRoleOfSpec(hfs, at(`${PASSPORT}passport.config.spec.ts`)), null)
})

test("a declared-logic spec is held to the unit-spec form: its subject comes out of a compiled testing module", () => {
    const tester = ruleTester({ root: TYPED_ROOT, hfs: hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, TYPED_ROOT) })
    const filename = at(`${PASSPORT}passport.kit.spec.ts`)
    assert.doesNotThrow(() => { tester.run("spec-builds-with-testing-module", specBuildsWithTestingModule, {
        valid: [{ filename, code: 'import { Test } from "@nestjs/testing"\nconst PASSWORD = Symbol("password")\nit("x", async () => {\n  const moduleRef = await Test.createTestingModule({ providers: [{ provide: PASSWORD, useValue: 1 }] }).compile()\n  expect(moduleRef.get(PASSWORD)).toBe(1)\n})' }],
        invalid: [{ filename, code: 'it("x", () => { expect(1).toBe(1) })', errors: [{ messageId: "noModule" }] }],
    }) })
})
