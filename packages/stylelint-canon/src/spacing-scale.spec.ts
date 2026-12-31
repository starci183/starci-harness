import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import stylelint from "stylelint"
import { spacingScale } from "./spacing-scale.ts"
import { lintRule, textAt } from "./testing.ts"

const rule = (declarations: string) => lintRule("spacing-scale", `[data-a] { ${declarations} }`, "apps/web/src/app/x.css")

test("accepts every step of the scale where a step is carried: a custom property and brand.css", async () => {
  assert.deepEqual(await rule("--card-gap: 0.25rem; --card-inset: 3rem; --row-padding: 24px;"), [])
  assert.deepEqual(await lintRule("spacing-scale", ":root { padding: 1rem; --card-inset: 0.75rem; }", "apps/web/src/modules/brand/brand.css"), [])
  assert.deepEqual(await rule("margin: -1px; gap: 1px; padding: 2px; padding-block: 0;"), [])
})

test("refuses a step written as a length where content is placed, a fallback included", async () => {
  for (const declaration of ["padding: 1rem;", "gap: 12px;", "margin-inline: calc(-1 * var(--card-inset, 0.75rem));", "top: 1rem;", "inset-block-start: 0.5rem;"]) {
    const warnings = await rule(declaration)
    assert.equal(warnings.length, 1, declaration)
    assert.match(textAt(warnings, 0), /is a distance written in place/, declaration)
  }
})

test("judges a custom property that carries a gap or an inset by the same steps", async () => {
  assert.deepEqual(await rule("--card-inset: 1rem; --region-gap: 3rem;"), [])
  assert.equal((await rule("--card-inset: 1.25rem;")).length, 1)
  assert.equal((await rule("--region-gap: 40px;")).length, 1)
})

test("refuses a length between the steps or above the last, wherever it is written", async () => {
  const meter = await rule("gap: 0.375rem;")
  assert.equal(meter.length, 1)
  assert.match(textAt(meter, 0), /gap: 0\.375rem.*not a step of the spacing scale/)
  assert.equal((await rule("padding: 1.25rem;")).length, 1)
  assert.equal((await rule("padding: 20px;")).length, 1)
  assert.equal((await rule("margin: -3px; padding: 3px;")).length, 2)
  assert.equal((await rule("padding: var(--grammar-inset, 1.25rem);")).length, 1)
  assert.equal((await rule("gap: calc(4rem + 2px);")).length, 1)
  assert.equal((await rule("--pane-inset-inline: 2.5rem;")).length, 1)
})

test("refuses a fluid spacing value", async () => {
  const warnings = await rule("padding-inline: clamp(1rem, 3vw, 2rem);")
  assert.ok(warnings.some((warning) => /fluid/.test(warning.text)))
  assert.equal((await rule("gap: 2vw;")).length, 1)
})

test("does not judge widths, positions, font-relative or proportional lengths", async () => {
  assert.deepEqual(await rule("width: 1rem; padding: 0.125em 0.375em; margin-inline: 5%; top: 4px;"), [])
})

// The Grammar keeps no spec suite (contexts/ui/screen.md), so its stylesheets are judged here, read from the
// sibling package by relative path (packages/README.md).
const here = path.dirname(fileURLToPath(import.meta.url))
const grammarSrc = path.resolve(here, "..", "..", "grammar", "src")

test("every Grammar stylesheet keeps its spacing on the scale", async () => {
  const sheets = ["common", "core", "offset-pop"].flatMap((entry) => fs.readdirSync(path.join(grammarSrc, entry)).filter((name) => name.endsWith(".css")).map((name) => path.join(grammarSrc, entry, name)))
  assert.ok(sheets.length > 5)
  const found: string[] = []
  for (const file of sheets) {
    const result = await stylelint.lint({ code: fs.readFileSync(file, "utf8"), codeFilename: file, config: { plugins: [spacingScale.plugin], rules: { [spacingScale.ruleName]: true } } })
    // the Grammar writes the scale itself; an app names it, so only a step off the scale is a fault here
    for (const warning of (result.results[0]?.warnings ?? []).filter((entry) => !entry.text.includes("written in place"))) found.push(`${path.relative(grammarSrc, file)}:${String(warning.line)} ${warning.text}`)
  }
  assert.deepEqual(found, [])
})
