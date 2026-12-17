import assert from "node:assert/strict"
import test from "node:test"
import { brandManifest, paletteRepo } from "./palette-repo.testing.ts"
import { lintRule, textAt } from "./testing.ts"

const BRAND = "packages/brand/src/modules/brand/brand.css"
const repo = () =>
  paletteRepo({
    "packages/brand/package.json": brandManifest("--nivo-"),
    [BRAND]: ":root { --nivo-agent-blue-soft: oklch(95% 0.03 255); }\n",
    "apps/web/package.json": JSON.stringify({ name: "web" }),
  })

test("the declaring brand package's brand.css defines its palette; no other stylesheet may", async (t) => {
  const r = repo()
  t.after(r.dispose)
  assert.deepEqual(await lintRule("palette-owner", ":root { --nivo-agent-blue-soft: oklch(95% 0.03 255); }", r.at(BRAND)), [])
  for (const file of ["apps/web/src/app/globals.css", "apps/web/src/components/Card/card.css", "apps/web/src/modules/brand/brand.css", "packages/ui/src/leaf.css"]) {
    const warnings = await lintRule("palette-owner", ":root { --nivo-agent-blue-soft: var(--accent); }", r.at(file))
    assert.equal(warnings.length, 1, file)
    assert.match(textAt(warnings, 0), /--nivo-agent-blue-soft.*prefix `--nivo-`.*brand package's `modules\/brand\/brand\.css`/)
  }
})

test("a read with var() is no definition, and a custom property under another name is the stylesheet's own", async (t) => {
  const r = repo()
  t.after(r.dispose)
  const file = r.at("apps/web/src/components/Card/card.css")
  assert.deepEqual(await lintRule("palette-owner", "[data-a] { color: var(--nivo-agent-blue-ink); --row-index: 1; }", file), [])
})

test("an @property registration of a palette token is a definition", async (t) => {
  const r = repo()
  t.after(r.dispose)
  const warnings = await lintRule("palette-owner", '@property --nivo-agent-blue-soft { syntax: "<color>"; inherits: true; initial-value: red; }', r.at("apps/web/src/app/a.css"))
  assert.equal(warnings.length, 1)
  assert.match(textAt(warnings, 0), /@property --nivo-agent-blue-soft/)
})

test("an app with no declared prefix has no palette: the rule says nothing", async (t) => {
  const r = paletteRepo({ "packages/brand/package.json": JSON.stringify({ name: "brand" }), "apps/web/src/app/a.css": "" })
  t.after(r.dispose)
  assert.deepEqual(await lintRule("palette-owner", ":root { --nivo-x: red; }", r.at("apps/web/src/app/a.css")), [])
})

test("a brand file of a package that did not declare the prefix may not define it", async (t) => {
  const r = repo()
  t.after(r.dispose)
  assert.equal((await lintRule("palette-owner", ":root { --nivo-x: red; }", r.at("apps/web/src/modules/brand/brand.css"))).length, 1)
})

test("an invalid prefix declares no palette", async (t) => {
  const r = paletteRepo({ "packages/brand/package.json": brandManifest("--accent-"), "apps/web/src/app/a.css": "" })
  t.after(r.dispose)
  assert.deepEqual(await lintRule("palette-owner", ":root { --accent-x: red; }", r.at("apps/web/src/app/a.css")), [])
})
