import assert from "node:assert/strict"
import test from "node:test"
import { FILES, lintRule, textAt, lint } from "./testing.ts"

const rule = (code: string, file = FILES.globals) => lintRule("globals-shape", code, file)

test("accepts imports, sources and alias tokens in a root, dark or theme block", async () => {
  const code = `
@import "@starci/grammar/layers.css";
@import "tailwindcss";
@import url("./brand.css");
@source "../components";
:root { --page-x: var(--grammar-page-inset); }
:root, .dark { --page-y: calc(var(--grammar-region-gap) * 2); }
[data-theme="dark"] { --page-z: var(--grammar-row-gap); }
@theme inline { --color-brand: var(--accent); }
`
  assert.deepEqual(await rule(code), [])
})

test("accepts url() syntax for @starci/grammar/layers.css as the first import", async () => {
  const code = `
@import url("@starci/grammar/layers.css");
@import "tailwindcss";
@import "@starci/grammar/common.css";
`
  assert.deepEqual(await rule(code), [])
})

test("refuses globals.css importing tailwindcss or grammar without @starci/grammar/layers.css", async () => {
  const withTailwind = await rule(`@import "tailwindcss";\n@import "@starci/grammar/common.css";`)
  assert.equal(withTailwind.length, 1)
  assert.match(textAt(withTailwind, 0), /@starci\/grammar\/layers\.css/)

  const grammarOnly = await rule(`@import "@starci/grammar/common.css";`)
  assert.equal(grammarOnly.length, 1)
  assert.match(textAt(grammarOnly, 0), /@starci\/grammar\/layers\.css/)
})

test("refuses @starci/grammar/layers.css when it is not the first import", async () => {
  const afterTailwind = await rule(`@import "tailwindcss";\n@import "@starci/grammar/layers.css";`)
  assert.equal(afterTailwind.length, 1)
  assert.match(textAt(afterTailwind, 0), /first `@import`/)

  const afterBrand = await rule(`@import "./brand.css";\n@import "@starci/grammar/layers.css";\n@import "tailwindcss";`)
  assert.equal(afterBrand.length, 1)
  assert.match(textAt(afterBrand, 0), /first `@import`/)
})

test("refuses a class or element rule", async () => {
  const warnings = await rule(".card { color: var(--accent); }")
  assert.equal(warnings.length, 1)
  assert.match(textAt(warnings, 0), /\.card/)
  assert.equal((await rule("body { margin: 0; }")).length, 1)
})

test("refuses at-rules other than @import, @source and @theme", async () => {
  assert.equal((await rule("@layer base { :root { --a: var(--accent); } }")).length, 1)
  assert.equal((await rule("@media (min-width: 40rem) { :root { --a: var(--accent); } }")).length, 1)
  assert.equal((await rule("@custom-variant dark (&:where(.dark, .dark *));")).length, 1)
})

test("refuses a declaration that is not a custom property", async () => {
  const warnings = await rule(":root { color: var(--accent); }")
  assert.equal(warnings.length, 1)
  assert.match(textAt(warnings, 0), /not a token/)
  assert.equal((await rule("html { scroll-behavior: smooth; }")).length, 1)
})

test("refuses a token that writes a value instead of aliasing grammar tokens", async () => {
  const warnings = await rule(":root { --page-x: 3rem; --page-y: color-mix(in oklab, var(--accent), white); }")
  assert.equal(warnings.length, 2)
  assert.match(textAt(warnings, 0), /writes a value/)
})

test("refuses a bare declaration at the top level", async () => {
  assert.equal((await rule("--x: var(--accent);")).length, 1)
})

test("only judges globals.css", async () => {
  assert.deepEqual(await rule(".card { color: var(--accent); }", FILES.module), [])
  assert.deepEqual(await rule(".card { color: var(--accent); }", FILES.css), [])
})

test("a value or a private token in globals.css is one finding", async () => {
  const values = await lint(":root { --accent: #fff; --radius-lg: 8px }", FILES.globals)
  assert.deepEqual(values.map((warning) => warning.rule), ["starci/globals-shape", "starci/globals-shape"])
  const own = await lint(":root { --grammar-row-gap: 12px }", FILES.globals)
  assert.deepEqual(own.map((warning) => warning.rule), ["starci/no-grammar-private-token"])
})

