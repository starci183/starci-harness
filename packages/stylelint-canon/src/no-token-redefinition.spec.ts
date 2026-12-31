import assert from "node:assert/strict"
import test from "node:test"
import { FILES, lintRule, textAt } from "./testing.ts"

const rule = (code: string, file = FILES.module) => lintRule("no-token-redefinition", code, file)

test("refuses a CSS module that declares a semantic token; a private one is `no-grammar-private-token`'s", async () => {
  const warnings = await rule(".card { --accent: var(--foreground); --grammar-page-inset: var(--grammar-row-gap); --starci-core-anything: 1; }")
  assert.equal(warnings.length, 1)
  assert.match(textAt(warnings, 0), /--accent.*CSS module/)
})

test("refuses the same redefinition in *.fragment.css and any other stylesheet; globals.css is `globals-shape`'s", async () => {
  assert.deepEqual(await rule(":root { --muted: var(--foreground); }", FILES.globals), [])
  assert.equal((await rule(".a { --radius: 0.5rem; }", FILES.css)).length, 1)
  assert.equal((await rule(".card-root { --accent: #7547ff; --surface: #fff; --grammar-row-gap: 1rem; --starci-core-track: #eee; }", "apps/web/src/components/Card/card.fragment.css")).length, 2)
})

test("refuses registering a grammar token with @property", async () => {
  const warnings = await rule("@property --accent { syntax: '<color>'; inherits: true; initial-value: black; }")
  assert.equal(warnings.length, 1)
  assert.match(textAt(warnings, 0), /@property --accent/)
})

test("allows a local custom property that is not a grammar token", async () => {
  assert.deepEqual(await rule(".card { --row-index: 3; --card-offset: var(--grammar-row-gap); }"), [])
})

test("allows brand.css and src/app/theme.css to set public grammar tokens", async () => {
  assert.deepEqual(await rule(":root { --accent: #7547ff; --surface: #ffffff; --radius: 0.75rem; }", FILES.brand), [])
  assert.deepEqual(await rule(":root { --accent: #7547ff; --surface: #ffffff; --radius: 0.75rem; }", FILES.theme), [])
  assert.deepEqual(await rule(":root { --accent: #7547ff; --surface: #ffffff; --radius: 0.75rem; }", "fe/apps/web/src/app/theme.css"), [])
})
