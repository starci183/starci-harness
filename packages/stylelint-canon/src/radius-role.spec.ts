import assert from "node:assert/strict"
import test from "node:test"
import { FILES, lintRule, textAt } from "./testing.ts"

const rule = (code: string, file?: string) => lintRule("radius-role", code, file)

test("refuses a corner written in px, rem, em or %, in every stylesheet kind including brand.css", async () => {
  for (const file of Object.values(FILES)) {
    for (const value of ["8px", "0.5rem", "1em", "50%"]) {
      const warnings = await rule(`.a { border-radius: ${value}; }`, file)
      assert.equal(warnings.length, 1, `${file} ${value}`)
      assert.match(textAt(warnings, 0), /six roles/)
    }
  }
  assert.equal((await rule(".a { border-start-end-radius: 12px; }")).length, 1)
})

test("refuses a radius property other than the one knob, and the deleted corner tokens", async () => {
  for (const name of ["--field-radius", "--radius-lg"]) {
    const warnings = await rule(`.a { ${name}: 0.75rem; }`)
    assert.ok(warnings.some((warning) => /one knob/.test(warning.text)), name)
    // in brand.css the corner is `theme-layer-shape`'s one finding
    assert.deepEqual(await rule(`:root { ${name}: 0.75rem; }`, FILES.brand), [], name)
  }
  const read = await rule(".a { border-radius: var(--starci-core-surface-radius); }")
  assert.ok(read.some((warning) => /six roles replaced/.test(warning.text)))
})

test("accepts the one knob, a zero corner and a keyword", async () => {
  assert.deepEqual(await rule(":root { --radius: 0.5rem; }", FILES.brand), [])
  assert.deepEqual(await rule(".a { border-radius: 0; } .b { border-radius: inherit; }"), [])
})
