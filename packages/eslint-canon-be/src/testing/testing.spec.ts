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
import { at, fixtureHfs, typedTester } from "../../fixtures/typed/tester.ts"
import { e2eAssertsPersistedState, noCallOnlySpec, rules } from "./testing.ts"
import { canonRuleTester } from "../../fixtures/rule-tester.ts"

/** Rules that need only slots: the parser is untyped, so any number of virtual files may be linted. */
const tester = canonRuleTester({
  languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module" },
  settings: { starci: { hfs: fixtureHfs() } },
})
/** The one rule that reads types: the default project holds at most eight virtual files, so it has its own tester. */
const typed = typedTester()

const UNIT = at("src/features/api/checkout/application/add-to-cart.handler.spec.ts")
const SRC = at("src/features/api/checkout/application/add-to-cart.handler.ts")
const E2E = at("src/tests/e2e/checkout/project-enroll.e2e-spec.ts")

test("every rule this law declares is exported under its published name", () => {
  for (const [name, rule] of Object.entries(rules)) {
    assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
  }
})

test("contexts/code/be/test/assert.yaml: a spec whose every assertion is a call restates the source", () => {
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

test("contexts/code/be/test/fake.yaml: an e2e that never reads state back only proves the server replied", () => {
  const READER = "import { EntityManager, DataSource, QueryRunner } from 'typeorm'\n"
  const WORLD = "import { useTestWorld } from '../../world/test-world.contracts'\n"
  assert.doesNotThrow(() => { typed.run("e2e-asserts-persisted-state", e2eAssertsPersistedState, {
    valid: [
      // the flow reads a row back through the entity manager, whatever it calls it
      { filename: E2E, code: READER + "declare const store: EntityManager\nit('x', async () => { expect(await store.query('select 1')).toBe(1) })" },
      { filename: E2E, code: READER + "declare const source: DataSource\nit('x', async () => { expect(await source.manager.query('select 1')).toBe(1) })" },
      { filename: E2E, code: READER + "declare const runner: QueryRunner\nit('x', async () => { expect(await runner.query('select 1')).toBe(1) })" },
      // the manager is handed to a fixture reader
      { filename: E2E, code: READER + "declare const em: EntityManager\ndeclare const orderRows: (manager: EntityManager) => Promise<number>\nit('x', async () => { expect(await orderRows(em)).toBe(1) })" },
      // the world's own state reads: a connection's entity manager and a sibling service's API
      { filename: E2E, code: WORLD + "const world = useTestWorld()\nit('x', async () => { expect(await world.db.core.find()).toEqual([]) })" },
      { filename: E2E, code: WORLD + "const w = useTestWorld()\nit('x', async () => { expect(await w.services.billing.api.balance()).toBe(0) })" },
      // a unit spec is a different lane
      { filename: UNIT, code: "it('x', () => { expect(a).toBe(1) })" },
    ],
    invalid: [
      { filename: E2E, code: "it('x', async () => { expect(response.status).toBe(200) })", errors: [{ messageId: "noState" }] },
      // a world that only waits and calls reads nothing back
      { filename: E2E, code: WORLD + "const world = useTestWorld()\nit('x', async () => { expect(await world.waitFor('x', async () => 1)).toBe(1) })", errors: [{ messageId: "noState" }] },
      // `db` on a value that is not the world proves nothing
      { filename: E2E, code: WORLD + "const world = useTestWorld()\nit('x', () => { expect(world.other.db.find()).toBe(1) })", errors: [{ messageId: "noState" }] },
      // the name entityManager on a value that is not one proves nothing
      { filename: E2E, code: "declare const entityManager: { find(): number }\nit('x', () => { expect(entityManager.find()).toBe(1) })", errors: [{ messageId: "noState" }] },
      // importing the type is not reading state
      { filename: E2E, code: READER + "it('x', async () => { expect(response.status).toBe(200) })", errors: [{ messageId: "noState" }] },
    ],
  }) })
})

