// The unit ids the CLI reads from an app's declaration (shared/stack-units.ts): the same rules as @starci/hfs's stack-units.mts.
import assert from "node:assert/strict"
import test from "node:test"
import { declaredUnits, inLevel, isProdEnv, isUnitId, levelOf, resolveUnit, unitOrUndefined, unitSlug } from "./stack-units.js"

const DOC = { environments: { "dev/self-hosted": {}, "dev/control": {}, "prod/control": {}, "staging/saas": {}, production: {} } }

void test("a unit id is <env>/<stack>; its level and slug follow, and a one-level key is no unit", () => {
    assert.equal(isUnitId("dev/self-hosted"), true)
    assert.equal(isUnitId("production"), false)
    assert.equal(isUnitId("dev/secrets"), false, "a stack is never named after a unit entry")
    assert.equal(levelOf("prod/control"), "prod")
    assert.equal(levelOf("control"), null)
    assert.equal(unitSlug("prod/control"), "prod-control")
    assert.deepEqual(declaredUnits(DOC), ["dev/self-hosted", "dev/control", "prod/control", "staging/saas"])
})

void test("a bare environment resolves when it holds one stack, and is refused when it holds several or none", () => {
    const units = declaredUnits(DOC)
    assert.equal(resolveUnit(units, "prod"), "prod/control")
    assert.equal(resolveUnit(units, "dev/self-hosted"), "dev/self-hosted")
    assert.throws(() => resolveUnit(units, "dev"), { code: "STACKS_UNIT_AMBIGUOUS" })
    assert.throws(() => resolveUnit(units, "production"), { code: "STACKS_UNIT_UNKNOWN" })
    assert.equal(unitOrUndefined(DOC, "dev"), undefined)
    assert.equal(unitOrUndefined(DOC, "staging"), "staging/saas")
})

void test("prod is told from a unit id or a bare environment", () => {
    assert.equal(isProdEnv("prod"), true)
    assert.equal(isProdEnv("prod/control"), true)
    assert.equal(isProdEnv("dev/self-hosted"), false)
    assert.equal(inLevel("dev/self-hosted", "dev"), true)
})
