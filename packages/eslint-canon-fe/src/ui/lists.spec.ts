/**
 * Twin tests for the list rules (`FE_LIST_KEY`, under `fe-size-and-state-budget`).
 *
 *   node --test src/ui/lists.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { RuleTester } from "eslint"
import { canonTester } from "../../fixtures/typed/tester.ts"
import tsParser from "@typescript-eslint/parser"
import { noInlineLiteralPropInList, rules } from "./lists.ts"

const tester = canonTester(new RuleTester({
  languageOptions: {
    parser: tsParser,
    ecmaVersion: 2022,
    sourceType: "module",
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
}))

const FILE = "src/components/blocks/Feed/component.tsx"

test("every rule this law declares is a rule", () => {
  for (const [name, rule] of Object.entries(rules)) assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
})

test("no object or array literal prop on a component inside a map", () => {
  assert.doesNotThrow(() => {
  tester.run("no-inline-literal-prop-in-list", noInlineLiteralPropInList, {
    valid: [
      { filename: FILE, code: "const A = () => rows.map((row) => <Row key={row.id} row={row} />)" },
      { filename: FILE, code: "const A = () => rows.map((row) => <div key={row.id} style={{ color: 'red' }} />)" },
      { filename: FILE, code: "const A = () => <Card props={{ a: 1 }} />" },
      { filename: FILE, code: "const A = () => rows.map((row) => <Row key={row.id} onPick={() => pick(row)} />)" },
      { filename: FILE, code: "const A = () => rows.map((row) => <Row key={row.id} tags={[]} />)" },
      { filename: FILE, code: "const A = () => <List render={() => <Row cells={[1, 2]} />} />" },
    ],
    invalid: [
      {
        filename: FILE,
        code: "const A = () => rows.map((row) => <Avatar key={row.id} props={{ size: 'sm' }} />)",
        errors: [{ messageId: "literal" }],
      },
      {
        filename: FILE,
        code: "const A = () => rows.map((row) => <Row key={row.id} columns={['a', 'b']} />)",
        errors: [{ messageId: "literal" }],
      },
      {
        filename: FILE,
        code: "const A = () => rows.map((row) => <ui.Row key={row.id} options={{ dense: true }} />)",
        errors: [{ messageId: "literal" }],
      },
      {
        filename: FILE,
        code: "const A = () => rows.map((row) => <li key={row.id}><Badge tone={{ kind: 'x' }} /></li>)",
        errors: [{ messageId: "literal" }],
      },
    ],
  })

  })
})
