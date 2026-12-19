import assert from "node:assert/strict"
import test from "node:test"
import { FILES, lintRule, textAt } from "./testing.ts"

const rule = (code: string, file = FILES.css) => lintRule("no-grammar-private-token", code, file)

test("refuses writing a private token of the grammar, in any stylesheet", async () => {
  const warnings = await rule(".a { --grammar-page-inset: 2rem; --starci-core-x: 1; --offset-pop-y: 2; }")
  assert.equal(warnings.length, 3)
  assert.match(textAt(warnings, 0), /--grammar-page-inset.*written/)
  assert.equal((await rule(":root { --grammar-row-gap: 1px; }", FILES.brand)).length, 1)
})

test("refuses reading a private token", async () => {
  const warnings = await rule(".a { margin: var(--grammar-row-gap); padding: var( --starci-core-fill-top , 0 ); }")
  assert.equal(warnings.length, 2)
  assert.match(textAt(warnings, 0), /--grammar-row-gap.*read/)
})

test("allows HeroUI tokens and local custom properties", async () => {
  assert.deepEqual(await rule(".a { color: var(--accent); --row-index: 3; margin: var(--spacing); }"), [])
})

test("refuses --starci-core-*, --grammar-* and --offset-pop-* everywhere, including brand.css and src/app/theme.css (0 theme hook exemptions)", async () => {
  for (const file of [FILES.brand, FILES.theme, "fe/apps/web/src/app/theme.css", FILES.css, "apps/web/src/components/Card/card.fragment.css"]) {
    assert.equal((await rule(":root { --starci-core-field-ring: var(--accent); --starci-core-sidebar-weight: 500; }", file)).length, 2, file)
    assert.equal((await rule(":root { --grammar-choice-ring: var(--muted); --offset-pop-shadow: none; }", file)).length, 2, file)
  }
})
