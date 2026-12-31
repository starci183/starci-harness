/**
 * Twin tests for the explicit exported surface (`explicit-export-surface`): an exported declaration states its type, once for each
 * declaration. The cases are packages/hfs/test/fixtures/explicit-surface-cases.json.
 *
 *   node --test src/code/explicit-surface.spec.ts
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import tsParser from "@typescript-eslint/parser"
import { Linter, RuleTester } from "eslint"
import ts from "typescript"
import { declarationSurface } from "@starci/hfs/runtime/scripts/lib/declaration-surface.mjs"
import { at, canonTester, plainTester } from "../../fixtures/tester.ts"
import { eslintPlugin } from "../lib/eslint-boundary.ts"
import { why } from "../lib/why.ts"
import { recommended, rules } from "./explicit-surface.ts"

interface Case {
  readonly name: string
  readonly code: string
  readonly open: boolean
  readonly annotate: readonly string[]
}

const { cases } = JSON.parse(
  readFileSync(new URL("../../../hfs/test/fixtures/explicit-surface-cases.json", import.meta.url), "utf8"),
) as { cases: readonly Case[] }

const languageOptions = { parser: tsParser, ecmaVersion: 2022, sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } } as const
const tester = canonTester(new RuleTester({ languageOptions }))
const rule = rules["explicit-export-surface"]

test("`explicit-export-surface`: the rule carries its finding code and stands at error", () => {
  assert.equal(why["explicit-export-surface"].code, "HFS_EXPLICIT_EXPORT_SURFACE")
  assert.deepEqual(recommended, { "starci-fe/explicit-export-surface": "error" })
})

test("`explicit-export-surface`: the inferred exports are reported and the explicit ones pass", () => {
  assert.doesNotThrow(() =>
    tester.run("explicit-export-surface", rule, {
      valid: cases.filter((fixture) => !fixture.open).map((fixture) => ({ name: fixture.name, filename: "src/case.tsx", code: fixture.code })),
      invalid: cases
        .filter((fixture) => fixture.open)
        .map((fixture) => ({
          name: fixture.name,
          filename: "src/case.tsx",
          code: fixture.code,
          errors: fixture.annotate.map(() => ({ messageId: "inferred" })),
        })),
    }),
  )
})

const lint = (code: string, filename: string): readonly Linter.LintMessage[] =>
  new Linter().verify(
    code,
    [{ files: ["**/*.{ts,tsx,mts,cts,mjs}"], languageOptions, plugins: { "starci-fe": eslintPlugin({ meta: { name: "starci-fe" }, rules }) }, rules: { "starci-fe/explicit-export-surface": "error" } }],
    { filename },
  )

for (const fixture of cases) {
  test(`\`explicit-export-surface\` places what the classifier finds: ${fixture.name}`, () => {
    const classified = declarationSurface(ts, "src/case.tsx", fixture.code)
    assert.ok(classified, "the compiler has transpileDeclaration")
    const messages = lint(fixture.code, "src/case.tsx")
    assert.equal(messages.length > 0, classified.length > 0, "a file is reported exactly when the classifier finds something")
    assert.equal(messages.length > 0, fixture.open)
    assert.equal(messages.length, classified.length, "one report per problem")
    for (const [at, problem] of classified.entries()) {
      const message = messages[at]
      assert.ok(message)
      assert.match(message.message, new RegExp(`^HFS_EXPLICIT_EXPORT_SURFACE: \`${problem.name}\``))
      assert.ok(message.message.includes(`Annotate the ${problem.annotate}.`), message.message)
      const before = fixture.code.slice(0, problem.start).split("\n")
      assert.deepEqual([message.line, message.column], [before.length, (before.at(-1) ?? "").length + 1])
    }
  })
}

test("`explicit-export-surface`: the parameter of an exported component is `public-component-signature`'s one finding", () => {
  assert.doesNotThrow(() =>
    plainTester().run("explicit-export-surface", rule, {
      valid: [{ filename: at("apps/web/src/components/leaves/Amount/index.tsx"), code: "export const Amount = (props) => <span>{props.value}</span>" }],
      invalid: [],
    }),
  )
})

test("`explicit-export-surface`: a message says what to write and never offers a fix that hides the type", () => {
  const [hook] = lint("export const useAvatar = () => useUpload()\n", "src/useAvatar.ts")
  assert.ok(hook)
  assert.match(hook.message, /`useAvatar` is exported with an inferred type \(Function must have an explicit return type annotation\)/)
  assert.match(hook.message, /Annotate the return type\. Write the return type after the parameter list/)
  assert.equal(hook.fix, undefined)
  assert.doesNotMatch(hook.message, /\bany\b/)
  const [param] = lint("export function twice(value): number { return 1 }\n", "src/twice.ts")
  assert.match(param?.message ?? "", /Annotate the parameter type\./)
})

test("`explicit-export-surface`: declaration files and scripts are not judged", () => {
  assert.deepEqual(lint("export const a = make()\n", "src/a.d.ts"), [])
  assert.deepEqual(lint("export const a = make()\n", "src/a.mjs"), [])
})
