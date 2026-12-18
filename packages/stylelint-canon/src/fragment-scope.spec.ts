import assert from "node:assert/strict"
import test from "node:test"
import { FILES, lint, lintRule, textAt } from "./testing.ts"

const REGION = "apps/web/src/components/site/site-hero.fragment.css"
const rule = (code: string, file = REGION) => lintRule("fragment-scope", code, file)

test("a valid prefixed region file passes, with raw values, its own keyframes and properties", async () => {
  const code = `
.site-hero { position: absolute; padding: 7px; color: #123456; border-radius: 9px; --site-hero-glow: 3px; animation: site-hero-pulse 2s infinite; }
.site-hero-art, .site-hero__layer:hover > svg { width: 120px; }
.site-hero.is-open[data-open="true"] .child { opacity: 1; }
@media (min-width: 37rem) { .site-hero { margin: 5px; } }
@keyframes site-hero-pulse { from { opacity: 0.5; } 50.5% { opacity: 1; } to { opacity: 0.5; } }
`
  assert.deepEqual(await rule(code), [])
  assert.deepEqual(await lint(code, REGION), [], "no rule of the canon reports a valid region file")
})

test("a class without the file's prefix is refused, also one that only shares letters with it", async () => {
  const found = await rule(".hero { color: red; }\n.site-heroine { color: red; }\n.site-hero { color: red; }")
  assert.equal(found.length, 2)
  assert.match(textAt(found, 0), /\.hero.*does not start with a class named `\.site-hero`/)
})

test("a selector must start with the prefixed class: an element or an id first is refused", async () => {
  assert.equal((await rule("a { color: red; }")).length, 1)
  assert.equal((await rule("div.site-hero { color: red; }")).length, 1)
  assert.equal((await rule("#site-hero { color: red; }")).length, 1)
  assert.equal((await rule(".site-hero, .other { color: red; }")).length, 1)
})

test("an unprefixed @keyframes name and an unprefixed custom property are refused", async () => {
  const found = await rule("@keyframes spin { to { opacity: 1; } }\n.site-hero { --glow: 1px; }\n@property --accent-x { syntax: '*'; inherits: false; }")
  assert.equal(found.length, 3)
  assert.match(textAt(found, 0), /@keyframes spin/)
  assert.deepEqual(await rule("@keyframes site-hero-spin { to { opacity: 1; } }\n@-webkit-keyframes site-hero-spin { to { opacity: 1; } }"), [])
})

test(":root, html, body and Grammar stamps are refused", async () => {
  for (const selector of [":root", "html", "body", "html.dark", ".site-hero :root", ".site-hero body", "[data-grammar-tone]", ".site-hero [data-grammar-state=\"open\"]", "[data-starci-x]", ".site-hero [data-slot]"]) {
    assert.equal((await rule(`${selector} { color: red; }`)).length >= 1, true, selector)
  }
  assert.deepEqual(await rule(".site-hero-body { color: red; }\n.site-hero [data-open] { color: red; }"), [])
})

test("an invalid region name is refused", async () => {
  assert.equal((await rule(".Hero { color: red; }", "apps/web/src/Hero_Art.fragment.css")).length, 1)
  assert.match(textAt(await rule(".a { color: red; }", "apps/web/src/Hero_Art.fragment.css"), 0), /not a valid Fragment stylesheet name/)
})

test("the look rules are off in a Fragment file and the integrity rules stay on", async () => {
  const look = ".site-hero { color: #fff; gap: 6px; border-radius: 9px; width: 4px; }"
  assert.deepEqual(await lint(look, REGION), [])
  const integrity = await lint(".site-hero { color: red !important; --accent: red; --grammar-gap: 1px; }\n/* stylelint-disable */", REGION)
  assert.deepEqual([...new Set(integrity.map((warning) => warning.rule))].sort(), ["starci/fragment-scope", "starci/no-grammar-private-token", "starci/no-important", "starci/no-inline-lint-config", "starci/no-token-redefinition"].sort())
  assert.equal((await lintRule("no-css-module", ".a { color: red; }", FILES.module)).length, 1)
})

test("the same CSS in an ordinary stylesheet is still judged by the look rules", async () => {
  const warnings = await lint(".site-hero { color: #fff; }", FILES.css)
  assert.ok(warnings.some((warning) => warning.rule === "starci/no-class-selector"))
  assert.ok(warnings.some((warning) => warning.rule === "starci/raw-brand-value"))
})

test("globals.css keeps its shape: a prefixed class there is still refused", async () => {
  const warnings = await lint(".site-hero { color: var(--accent); }", FILES.globals)
  assert.deepEqual(warnings.map((warning) => warning.rule), ["starci/globals-shape"])
  assert.deepEqual(await lintRule("fragment-scope", ".hero { color: red; }", FILES.globals), [])
})

const SHARED = "apps/web/src/app/site.fragment.css"

test("the shared app file src/app/site.fragment.css takes the prefix site-", async () => {
  const code = ".site-float { animation: site-float 3s; --site-glow: 4px; width: 99px; }\n.site-card:hover { color: #abc; }\n@keyframes site-float { to { opacity: 1; } }"
  assert.deepEqual(await rule(code, SHARED), [])
  assert.deepEqual(await lint(code, SHARED), [])
})

test("the shared file refuses a class of another prefix, unprefixed keyframes, a property and a global selector", async () => {
  const found = await rule(".blog-card { color: red; }\n@keyframes float { to { opacity: 1; } }\n.site-a { --glow: 1px; }\n:root { --site-x: 1px; }\nbody { margin: 0; }", SHARED)
  assert.equal(found.length, 5)
  assert.match(textAt(found, 0), /\.blog-card.*does not start with a class named `\.site`/)
})

test("a Grammar class or stamp is refused anywhere in a selector, descendants included; state attributes and prefixed classes pass", async () => {
  for (const selector of [".site-demo-main .starci-core-page-fill", ".site-own-region .starci-step-shape[data-selected=\"true\"]", ".starci-core-card", ".site-a > .grammar-common-x", ".site-a:not(.offset-pop-sheet)", ".site-own-region [data-grammar-flow-run=\"true\"]"]) {
    assert.equal((await rule(`${selector} { opacity: 1; }`, SHARED)).length, 1, selector)
  }
  assert.deepEqual(await rule(".site-demo-main [data-selected=\"true\"] .site-card-starci { opacity: 1; }\n.site-grammar-art .site-starci-x { opacity: 1; }", SHARED), [])
})

test("a non-Grammar @layer wrapper is allowed and its rules are judged like top-level ones", async () => {
  assert.deepEqual(await rule("@layer utilities { .site-own-region { block-size: 100%; min-width: 0; } }", SHARED), [])
  assert.deepEqual(await rule("@layer { .site-own-region { block-size: 100%; } }", SHARED), [])
  assert.deepEqual(await rule("@layer base, components, utilities;", SHARED), [])
  assert.deepEqual(await rule("@layer site-own { .site-own-region { block-size: 100%; } }", SHARED), [])
  assert.equal((await rule("@layer utilities { .own-region { block-size: 100%; } }", SHARED)).length, 1)
})

test("Scenario 6 (site.fragment.css:11): @layer starci-* and @layer grammar-* are refused in Fragment stylesheets", async () => {
  const scenario6 = `
@layer starci-grammar-common {
    .site-own-region {
        display: block;
        box-sizing: border-box;
        min-width: 0;
        inline-size: 100%;
        block-size: 100%;
    }
}
`
  const found = await rule(scenario6, SHARED)
  assert.equal(found.length, 1)
  assert.equal(found[0]?.severity, "error")
  assert.match(textAt(found, 0), /@layer starci-grammar-common/)

  for (const snippet of [
    "@layer starci-grammar-lock { .site-hero { color: red; } }",
    "@layer starci-grammar-lock;",
    "@layer starci-ai-chat { .site-hero { color: red; } }",
    "@layer grammar-common { .site-hero { color: red; } }",
    "@layer grammar-lock;",
    "@layer starci { .site-hero { color: red; } }",
    "@layer grammar { .site-hero { color: red; } }",
    "@layer STARCI-grammar-common { .site-hero { color: red; } }",
    "@layer base, starci-grammar-common, utilities;",
    "@layer starci-grammar-common.override { .site-hero { color: red; } }",
    "@layer app.grammar-common { .site-hero { color: red; } }",
    "@layer utilities { @layer starci-grammar-lock { .site-hero { color: red; } } }",
    "@layer /* comment */ starci-grammar-common { .site-hero { color: red; } }",
  ]) {
    const warnings = await rule(snippet)
    assert.equal(warnings.length, 1, snippet)
    assert.equal(warnings[0]?.severity, "error", snippet)
  }

  const multi = await rule("@layer base, starci-grammar-common, grammar-lock, utilities;")
  assert.equal(multi.length, 2)
  assert.match(textAt(multi, 0), /@layer starci-grammar-common/)
  assert.match(textAt(multi, 1), /@layer grammar-lock/)
})

test("@layer starci-* and @layer grammar-* are also refused in globals.css, ordinary CSS, CSS modules and brand.css", async () => {
  for (const file of [FILES.globals, FILES.css, FILES.module, FILES.brand]) {
    const hitStarci = await rule("@layer starci-grammar-common { .a { color: red; } }", file)
    assert.equal(hitStarci.length, 1, `starci-* in ${file}`)
    assert.equal(hitStarci[0]?.severity, "error", `starci-* severity in ${file}`)

    const hitGrammar = await rule("@layer grammar-lock;", file)
    assert.equal(hitGrammar.length, 1, `grammar-* in ${file}`)

    const ok = await rule("@layer utilities { .a { color: red; } }", file)
    assert.deepEqual(ok, [], `utilities allowed in ${file}`)
  }
})

test("a Grammar private token is refused inside a prefixed selector (integrity rule, not scope)", async () => {
  const warnings = await lint(".site-step { --starci-step-line: var(--info-border); --grammar-flow-edge: 1px; }", SHARED)
  assert.ok(warnings.some((warning) => warning.rule === "starci/no-grammar-private-token"))
  assert.ok(warnings.some((warning) => warning.rule === "starci/no-token-redefinition"))
})
