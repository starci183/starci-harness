/**
 * Twin tests for the testing rules.
 *
 *   node --test src/testing/testing.spec.ts
 *
 * Several rules judge a WHOLE FILE, so the cases that matter are the near-misses: one real assertion among call
 * assertions must clear the first rule, and one state read anywhere must clear the e2e rule. A file-level rule that
 * fires on a file doing the right thing once is a rule everybody learns to disable. Path questions are answered by
 * the slot manifest and receivers by their type, so the cases are placed with `at()` under the typed fixture root.
 */
import assert from "node:assert/strict"
import test from "node:test"
import tsParser from "@typescript-eslint/parser"
import { at, fixtureHfs } from "../../fixtures/tester.ts"
import { noCallOnlySpec, rules } from "./testing.ts"
import { canonRuleTester } from "../../fixtures/rule-tester.ts"

/** Rules that need only slots: the parser is untyped, so any number of virtual files may be linted. */
const tester = canonRuleTester({
  languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module" },
  settings: { starci: { hfs: fixtureHfs() } },
})

const UNIT = at("src/features/api/checkout/application/add-to-cart.handler.spec.ts")
const SRC = at("src/features/api/checkout/application/add-to-cart.handler.ts")
const E2E = at("src/tests/e2e/checkout/project-enroll.e2e-spec.ts")

test("every rule this law declares is exported under its published name", () => {
  for (const [name, rule] of Object.entries(rules)) {
    assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
  }
})

test("contexts/code/test.md: a spec whose every assertion is a call restates the source", () => {
  assert.doesNotThrow(() => { tester.run("no-call-only-spec", noCallOnlySpec, {
    valid: [
      // asserts a result
      { filename: UNIT, code: "it('x', () => { expect(result.total).toBe(5000) })" },
      // a call assertion is fine ALONGSIDE a real one - the mail going out is an observable effect
      {
        filename: UNIT,
        code: "it('x', () => { expect(result.total).toBe(5000); expect(mailer.send).toHaveBeenCalledTimes(1) })",
      },
      // modifiers pass through: this is a real assertion, not a call one
      { filename: UNIT, code: "it('x', async () => { await expect(run()).rejects.toThrow() })" },
      // a file with no assertions is a different problem, and not this rule's
      { filename: UNIT, code: "it('x', () => { run() })" },
      // not a unit spec - the e2e lane has its own rule
      { filename: E2E, code: "it('x', () => { expect(pay.charge).toHaveBeenCalled() })" },
      // not a spec at all
      { filename: SRC, code: "const x = () => expect(a).toHaveBeenCalled()" },
    ],
    invalid: [
      {
        filename: UNIT,
        code: "it('x', () => { expect(payments.charge).toHaveBeenCalledWith(1) })",
        errors: [{ messageId: "callOnly" }],
      },
      {
        filename: UNIT,
        code: "it('a', () => { expect(a.b).toHaveBeenCalled() }); it('c', () => { expect(d.e).not.toHaveBeenCalled() })",
        errors: [{ messageId: "callOnly" }],
      },
    ],
  }) })
})

