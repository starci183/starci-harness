import assert from "node:assert/strict"
import test from "node:test"
import { FILES, lint, lintRule, textAt } from "./testing.ts"

const rule = (code: string, file?: string) => lintRule("raw-brand-value", code, file)

test("refuses a hex colour, a colour function and a pixel length outside brand.css", async () => {
  for (const file of [FILES.module, FILES.css]) {
    assert.equal((await rule(".a { color: #ff0000; }", file)).length, 1, `hex in ${file}`)
    assert.equal((await rule(".a { color: rgb(0 0 0); }", file)).length, 1, `rgb in ${file}`)
    assert.equal((await rule(".a { color: hsl(10 20% 30%); }", file)).length, 1, `hsl in ${file}`)
    assert.equal((await rule(".a { color: oklch(50% 0.1 20); }", file)).length, 1, `oklch in ${file}`)
    assert.equal((await rule(".a { width: 12px; }", file)).length, 1, `px in ${file}`)
  }
})

test("leaves globals.css to `globals-shape`, a distance to `spacing-scale`, a corner to `radius-role` and a private token to `no-grammar-private-token`", async () => {
  assert.deepEqual(await rule(":root { --accent: #fff; --x: 4px; }", FILES.globals), [])
  assert.deepEqual(await rule(".a { padding: 13px; border-radius: 8px; --grammar-row-gap: 12px; }"), [])
})

test("one finding for each value of a row written in place", async () => {
  const warnings = await lint(".row { padding: 13px; border-radius: 8px; color: red }", FILES.css)
  assert.deepEqual(warnings.map((warning) => warning.rule).filter((name) => name !== "starci/no-class-selector").sort(), ["starci/radius-role", "starci/raw-brand-value", "starci/spacing-scale"])
  assert.equal((await lint(":root { --card-gap: 13px; }", FILES.css)).length, 1)
})

test("refuses a type value written in place and a var() nobody publishes", async () => {
  const warnings = await rule(".a { font-weight: 700; line-height: 1.5; color: var(--nv-ink); }")
  assert.equal(warnings.length, 3)
  assert.match(textAt(warnings, 0), /font-weight: 700/)
  assert.match(textAt(warnings, 2), /var\(--nv-ink\).*does not publish/)
  assert.deepEqual(await lintRule("raw-brand-value", ".a { color: var(--page-ink); font-family: var(--font-mono); }", FILES.css, { appTokens: ["--page-ink"] }), [])
})

test("reports a declaration once, colour before length", async () => {
  const warnings = await rule(".a { border: 1px solid #fff; }")
  assert.equal(warnings.length, 1)
  assert.match(textAt(warnings, 0), /raw colour value/)
})

test("reads custom-property values too", async () => {
  assert.equal((await rule(".a { --gap: 4px; }")).length, 1)
})

test("allows every raw value inside brand.css", async () => {
  assert.deepEqual(await rule(":root { --accent: #7547ff; --background: oklch(97% 0 0); --gap: 4px; }", FILES.brand), [])
})

test("does not take a url fragment or a token reference for a raw value", async () => {
  assert.deepEqual(await rule(".a { background: url(#add); color: var(--accent); margin: 0 0 var(--grammar-row-gap); }"), [])
})

test("does not take a longer word or a rem length for a raw value", async () => {
  assert.deepEqual(await rule(".a { width: 12rem; animation-name: pxfade; }"), [])
})

test("refuses a named colour in a colour property and in a custom property of its own, outside brand.css", async () => {
  for (const file of [FILES.module, FILES.css]) {
    assert.equal((await rule(".a { color: red; }", file)).length, 1, `named in ${file}`)
    assert.equal((await rule(".a { border: 1rem solid navy; }", file)).length, 1, `border in ${file}`)
    assert.equal((await rule(":root { --x: teal; }", file)).length, 1, `custom property in ${file}`)
  }
  assert.deepEqual(await rule(":root { --accent: teal; color: red; }", FILES.brand), [])
})

test("does not take a font, an animation, a keyword or a token for a named colour", async () => {
  const warnings = await rule(".a { animation-name: red; color: transparent; background: currentcolor; outline: 0; --font: Gold Sans; }")
  assert.deepEqual(warnings, [])
  assert.doesNotMatch(textAt(await rule(".a { font-family: Orange; }"), 0), /colour/)
})
