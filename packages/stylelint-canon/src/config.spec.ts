/**
 * Twin tests for the `starciStylelintConfig` factory (no rule is off) and the why map.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { assertEveryRuleOn, plugins, ruleNames, rules, starciStylelintConfig, why } from "./index.ts"
import type { StarciStylelintConfig } from "./index.ts"
import { brandManifest, paletteRepo } from "./palette-repo.testing.ts"
import { FILES, lint } from "./testing.ts"

test("the config runs every rule of the canon at error and ignores inline disables", () => {
  const config = starciStylelintConfig()
  assert.equal(ruleNames.length, Object.keys(rules).length)
  assert.equal(plugins.length, ruleNames.length)
  for (const name of ruleNames) {
    assert.ok(name.startsWith("starci/"), name)
    const entry = config.rules[name]
    assert.ok(entry === true || (Array.isArray(entry) && entry[0] === true), `${name} is not on`)
  }
  assert.equal(config.defaultSeverity, "error")
  assert.equal(config.ignoreDisables, true)
  assert.equal(config.ignoreFiles, undefined)
})

test("appTokens reach the two rules that read them, and no other", () => {
  const config = starciStylelintConfig({ appTokens: ["--page-ink"] })
  assert.deepEqual(config.rules["starci/raw-brand-value"], [true, { appTokens: ["--page-ink"] }])
  assert.deepEqual(config.rules["starci/no-apply-raw"], [true, { appTokens: ["--page-ink"] }])
  assert.equal(config.rules["declaration-no-important"], true)
})

test("the factory has no switch: any option but appTokens throws", () => {
  assert.throws(() => starciStylelintConfig({ rules: { "starci/no-class-selector": null } }), /no switch to turn a rule off/)
  assert.throws(() => starciStylelintConfig({ severity: "warning" }), /unknown option severity/)
  assert.throws(() => starciStylelintConfig({ ignoreFiles: ["**/*.css"] }), /unknown option ignoreFiles/)
})

test("appTokens must be custom-property names outside the grammar vocabulary", () => {
  assert.throws(() => starciStylelintConfig({ appTokens: ["page-ink"] }), /not a custom property name/)
  assert.throws(() => starciStylelintConfig({ appTokens: ["--accent"] }), /grammar token/)
  assert.throws(() => starciStylelintConfig({ appTokens: ["--grammar-anything"] }), /grammar token/)
})

test("assertEveryRuleOn refuses a rule that is off, downgraded, missing or hidden", () => {
  const good = () => starciStylelintConfig()
  const off = (mutate: (config: StarciStylelintConfig) => unknown): StarciStylelintConfig => {
    const config = good()
    mutate(config)
    return config
  }
  assert.throws(() => assertEveryRuleOn(off((config) => (config.rules["declaration-no-important"] = null))), /declaration-no-important is off/)
  assert.throws(() => assertEveryRuleOn(off((config) => (config.rules["starci/raw-brand-value"] = false))), /raw-brand-value is off/)
  assert.throws(
    () => assertEveryRuleOn(off((config) => (config.rules["starci/globals-shape"] = [true, { severity: "warning" }]))),
    /globals-shape is off or downgraded/,
  )
  assert.throws(() => assertEveryRuleOn(off((config) => delete config.rules["starci/palette-owner"])), /palette-owner is missing/)
  assert.throws(() => assertEveryRuleOn(off((config) => (config.defaultSeverity = "warning"))), /defaultSeverity/)
  assert.throws(() => assertEveryRuleOn(off((config) => (config.ignoreDisables = false))), /ignoreDisables/)
  assert.throws(() => assertEveryRuleOn(off((config) => (config.ignoreFiles = ["a.css"]))), /ignoreFiles/)
  assert.throws(
    () => assertEveryRuleOn(off((config) => (config.overrides = [{ files: ["**/*.module.css"], rules: { "starci/no-class-selector": null } }]))),
    /off or downgraded in overrides\[0\]/,
  )
  assert.doesNotThrow(() => assertEveryRuleOn(good()))
})

test("the config lints a clean stylesheet with no finding and no unknown-rule error", async () => {
  assert.deepEqual(await lint('[data-state="open"] { color: var(--accent); padding: var(--spacing); }', FILES.css), [])
})

test("every rule fires through the factory config on a stylesheet that breaks it", async (t) => {
  const repo = paletteRepo({ "packages/brand/package.json": brandManifest("--nivo-") })
  t.after(repo.dispose)
  const fired = new Set()
  const cases: [string, string | undefined][] = [
    [".a { color: white; }", undefined],
    [".a { width: 4px; }", undefined],
    [".a { @apply w-[4px]; }", undefined],
    [".a { @apply !p-4; }", undefined],
    [".a { border-radius: 8px; }", undefined],
    [":root { --accent: var(--accent); }", undefined],
    [".a { color: var(--accent); }", "repo/src/app/globals.css"],
    [".a { --accent: var(--muted); }", undefined],
    [".card { --accent: #fff; }", "repo/src/modules/brand/brand.css"],
    [".a { color: var(--accent); }", FILES.css],
    ["@media (min-width: 500px) { [data-a] { color: var(--accent); } }", FILES.css],
    ["@import \"other.css\";", FILES.globals],
    ["[data-a] { gap: var(--grammar-row-gap, 0.375rem); }", FILES.css],
    [".a { color: red; }", "repo/src/components/site-hero.fragment.css"],
    [".site-hero-tile { @apply flex size-11 items-center justify-center rounded-xl bg-surface-secondary; }", "repo/src/components/site-hero.fragment.css"],
    [":root { --nivo-agent-blue-soft: #fff; }", repo.at("apps/web/src/app/globals.css")],
    [".starci-core-alert .starci-core-button { color: var(--foreground); }", "packages/grammar/src/common/styles.css"],
  ]
  for (const [code, file] of cases) for (const warning of await lint(code, file)) fired.add(warning.rule)
  assert.deepEqual([...fired].sort(), [...ruleNames].sort())
  assert.deepEqual((await lint(".a { color: var(--accent) !important; }")).map((warning) => warning.rule), ["declaration-no-important"])
})

test("each rule has its own finding code, and the why map holds nothing else", () => {
  assert.deepEqual(Object.keys(why).sort(), Object.keys(rules).sort())
  for (const [name, entry] of Object.entries(why)) {
    assert.deepEqual(Object.keys(entry), ["code"], name)
    assert.match(entry.code, /^FE_[A-Z][A-Z_]+$/, `${name} code`)
  }
  assert.equal(new Set(Object.values(why).map((entry) => entry.code)).size, Object.keys(why).length)
})
