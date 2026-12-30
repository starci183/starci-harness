/** `fe-grammar-shim` fixtures prove that an app never re-exports a Grammar export under its own name, independently of a Grammar family. */
// proves: FE_GRAMMAR_SHIM
// proves: FE_GRAMMAR_SHIM
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { after } from "node:test"
import { Linter, RuleTester } from "eslint"
import tsParser from "@typescript-eslint/parser"
import { canonTester } from "../../fixtures/typed/tester.ts"
import { rules, recommended } from "./grammar-shim.ts"
import { eslintPlugin } from "../lib/eslint-boundary.ts"
import { why } from "../lib/why.ts"

/** A package folder named like the Grammar: its own entries re-export by design. */
const grammarRoot = mkdtempSync(join(tmpdir(), "grammar-shim-"))
writeFileSync(join(grammarRoot, "package.json"), JSON.stringify({ name: "@starci/grammar" }))
after(() => rmSync(grammarRoot, { recursive: true, force: true }))

const tester = () => canonTester(new RuleTester({ languageOptions: { parser: tsParser, ecmaVersion: "latest", sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } } }))
const shimRule = rules["no-grammar-shim"]
assert.ok(shimRule, "no-grammar-shim is published")
const shim = (name: string, source: string) => ({ messageId: "FE_GRAMMAR_SHIM", data: { name, source } })
const invalid = (code: string, ...errors: { readonly messageId: string; readonly data: { readonly name: string; readonly source: string } }[]) => ({ code, filename: "src/components/blocks/Card/index.tsx", errors })

test("`fe-grammar-shim` stands at error with its finding code", () => {
  assert.equal(recommended["starci-fe/no-grammar-shim"], "error")
  assert.equal(why["no-grammar-shim"].code, "FE_GRAMMAR_SHIM")
})

test(`\`fe-grammar-shim\`: a Grammar component is imported where it renders, never re-exported from an app path`, () => {
assert.doesNotThrow(() => {
  tester().run("no-grammar-shim", shimRule, {
    valid: [
      "import { SurfaceCard } from \"@starci/grammar/common\"; export const Panel = () => <SurfaceCard>body</SurfaceCard>",
      "import * as G from \"@starci/grammar/core\"; export const Panel = ({ children }) => <G.SurfaceCard>{children}</G.SurfaceCard>",
      "import { SurfaceCard } from \"@starci/grammar\"; const Card = SurfaceCard; export const Panel = () => <Card>body</Card>",
      "export type { ButtonProps } from \"@starci/grammar\"",
      "export { type ButtonProps } from \"@starci/grammar\"",
      "import type { ButtonProps } from \"@starci/grammar\"; export type { ButtonProps }",
      "export { Panel } from \"./Panel\"; export * from \"../Feed\"",
      "export { Grid } from \"@starci/grammarly\"",
      "const SurfaceCard = () => null; export { SurfaceCard }",
      { code: "export { SurfaceCard } from \"@starci/grammar/common\"; export * from \"@starci/grammar/core\"", filename: join(grammarRoot, "src", "index.ts") },
    ],
    invalid: [
      invalid("\"use client\"\n\nexport { SurfaceCard } from \"@starci/grammar/common\"", shim("`SurfaceCard`", "@starci/grammar/common")),
      invalid("export { SurfaceCard as Card, Button } from \"@starci/grammar\"", shim("`SurfaceCard`", "@starci/grammar"), shim("`Button`", "@starci/grammar")),
      invalid("export { type ButtonProps, Button } from \"@starci/grammar/offset-pop\"", shim("`Button`", "@starci/grammar/offset-pop")),
      invalid("export * from \"@starci/grammar/core\"", shim("every export", "@starci/grammar/core")),
      invalid("export * as Grammar from \"@starci/grammar\"", shim("`Grammar`", "@starci/grammar")),
      invalid("import { SurfaceCard } from \"@starci/grammar/common\"; export { SurfaceCard }", shim("`SurfaceCard`", "@starci/grammar/common")),
      invalid("import { SurfaceCard as Base } from \"@starci/grammar\"; export { Base as SurfaceCard }", shim("`SurfaceCard`", "@starci/grammar")),
      invalid("import * as G from \"@starci/grammar/core\"; export const Card = G.SurfaceCard", shim("`SurfaceCard`", "@starci/grammar/core")),
      invalid("import { SurfaceCard } from \"@starci/grammar\"; export default SurfaceCard", shim("`SurfaceCard`", "@starci/grammar")),
    ],
  })

})
})

test("a process that stays reads a package manifest again when it moves, in both directions", (t) => {
  const root = mkdtempSync(join(tmpdir(), "grammar-shim-moved-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const linter = new Linter({ cwd: root })
  const verdicts = (): number => linter.verify('export { SurfaceCard } from "@starci/grammar"', [{
    files: ["**/*.ts"],
    plugins: { fe: eslintPlugin({ meta: { name: "fe" }, rules }) },
    rules: { "fe/no-grammar-shim": "error" },
  }], { filename: join(root, "card.ts") }).length
  const manifest = join(root, "package.json")
  writeFileSync(manifest, JSON.stringify({ name: "an-app" }))
  assert.equal(verdicts(), 1)
  writeFileSync(manifest, JSON.stringify({ name: "@starci/grammar" }))
  assert.equal(verdicts(), 0)
  writeFileSync(manifest, JSON.stringify({ name: "an-app" }))
  assert.equal(verdicts(), 1)
})
