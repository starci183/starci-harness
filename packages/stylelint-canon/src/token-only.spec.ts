import assert from "node:assert/strict"
import test from "node:test"
import { FILES, lintRule, textAt } from "./testing.ts"
import type { StarciStylelintOptions } from "./index.ts"

const rule = (code: string, file?: string, options?: StarciStylelintOptions) => lintRule("token-only", code, file, options)

test("accepts grammar tokens, family tokens, math over tokens and neutral keywords", async () => {
  const code = `
.card {
  color: var(--accent);
  background-color: var(--surface);
  padding: var(--grammar-inline-gap);
  gap: calc(var(--grammar-row-gap) * 2);
  margin: 0 auto;
  border-radius: var(--radius);
  font-family: var(--font-mono);
  border-color: transparent;
  outline: none;
  width: 100%;
  box-shadow: var(--overlay-shadow);
  background: var(--surface) url(#add);
}
`
  assert.deepEqual(await rule(code), [])
})

test("refuses a length, number or word written in place for spacing, radius and typography", async () => {
  const code = `
.card {
  gap: 1rem;
  border-radius: 0.5rem;
  font-weight: 700;
  line-height: 1.5;
}
`
  const warnings = await rule(code)
  assert.equal(warnings.length, 4)
  assert.match(textAt(warnings, 0), /gap: 1rem.*spacing/)
  assert.match(textAt(warnings, 1), /radius/)
  assert.match(textAt(warnings, 2), /typography/)
})

test("refuses a named colour for a colour property and inside a shorthand", async () => {
  const warnings = await rule(".card { color: white; border: 0 solid red; background: linear-gradient(var(--accent), navy); }")
  assert.equal(warnings.length, 3)
  assert.match(textAt(warnings, 0), /colour value/)
  assert.match(textAt(warnings, 1), /named colour `red`/)
  assert.match(textAt(warnings, 2), /named colour `navy`/)
})

test("refuses a var() that names a token the grammar does not publish", async () => {
  const warnings = await rule(".card { color: var(--nv-ink); --local: var(--nv-paper); }")
  assert.equal(warnings.length, 2)
  assert.match(textAt(warnings, 0), /var\(--nv-ink\).*does not publish/)
})

test("judges the fallback of a var() like any other value", async () => {
  const warnings = await rule(".card { padding: var(--grammar-inline-gap, 1rem); margin: var(--grammar-row-gap, 0); }")
  assert.equal(warnings.length, 1)
  assert.match(textAt(warnings, 0), /padding/)
})

test("leaves hex, colour functions and px to raw-brand-value, so one span has one finding", async () => {
  assert.deepEqual(await rule(".card { color: #fff; background-color: rgb(0 0 0); border-radius: 8px; margin: 0 -12px; }"), [])
})

test("accepts a token the repository declared as an appToken, and refuses it otherwise", async () => {
  const code = ".card { color: var(--page-ink); }"
  assert.equal((await rule(code)).length, 1)
  assert.deepEqual(await rule(code, FILES.module, { appTokens: ["--page-ink"] }), [])
})

test("does not hold custom-property values or unrelated properties to a role", async () => {
  assert.deepEqual(await rule(".card { --row-index: 3; display: grid; z-index: 4; opacity: 0.5; }"), [])
})

test("applies to every stylesheet kind except the role check inside brand.css", async () => {
  assert.equal((await rule(".a { gap: 1rem; }", FILES.css)).length, 1)
  assert.equal((await rule(".a { gap: 1rem; }", FILES.globals)).length, 1)
  assert.deepEqual(await rule(":root { --gap: 1rem; }", FILES.brand), [])
})

test("refuses a font family named in a stylesheet; a Fragment sheet keeps the face it draws", async () => {
  for (const css of [".card { font-family: Inter, sans-serif; }", ".card { font: 1rem Arial; }"]) assert.match(textAt(await rule(css), 0), /typography/)
  assert.deepEqual(await rule(".demo { font-family: \"Segoe UI\", system-ui; }", "apps/web/src/components/blocks/Demo/demo.fragment.css"), [])
})
