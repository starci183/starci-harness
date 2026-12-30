/**
 * Twin tests for the file-layout rules.
 *
 *   node --test src/boundary/file-layout.spec.ts
 *
 * These rules ask the HFS slot view, so the cases that matter are the ones where a path looks governed and
 * is not (a folder named like a layer that no slot owns) and where it is governed at an unusual place.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { slotTester } from "../../fixtures/typed/tester.ts"
import {
  noRuntimeNamespace,
  rules,
} from "./file-layout.ts"

const tester = slotTester()

test("every rule this law declares is exported under its published name", () => {
  for (const [name, rule] of Object.entries(rules)) {
    assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
  }
})

test("contexts/code/fe/naming/unit-exports.yaml: a family is exported as members, not as one object", () => {
  assert.doesNotThrow(() => {
  tester.run("no-runtime-namespace", noRuntimeNamespace, {
    valid: [
      "export const CardRoot = () => null",
      // data, not a component family - the members are not component-shaped names
      "export const TONE = { muted: \"a\", accent: \"b\" }",
      // one member is not a namespace
      "export const Card = { Root: CardRoot }",
    ],
    invalid: [
      { code: "export const Card = { Root: CardRoot, Header: CardHeader }", errors: [{ messageId: "namespace" }] },
      { code: "export const Chip = { Dot: ChipDot, Label: ChipLabel } as const", errors: [{ messageId: "namespace" }] },
    ],
  })

  })
})
