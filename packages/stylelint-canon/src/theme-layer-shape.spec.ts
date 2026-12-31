import assert from "node:assert/strict"
import test from "node:test"
import { brandManifest, paletteRepo } from "./palette-repo.testing.ts"
import { FILES, lint, lintRule, textAt } from "./testing.ts"

const rule = (code: string, file = FILES.brand) => lintRule("theme-layer-shape", code, file)

test("accepts a light block and a dark block on HeroUI's tokens", async () => {
  const code = `
:root { color-scheme: light; --accent: #7547ff; --background: oklch(97% 0 0); --scrollbar: #ccc; }
.dark { color-scheme: dark; --accent: #9b7bff; --background: oklch(20% 0 0); }
`
  assert.deepEqual(await rule(code), [])
})

test("accepts the dark block as a media query or a data-theme selector", async () => {
  assert.deepEqual(await rule(":root { --accent: #fff; } @media (prefers-color-scheme: dark) { :root { --accent: #000; } }"), [])
  assert.deepEqual(await rule(':root { --accent: #fff; } [data-theme="dark"] { --accent: #000; }'), [])
})

test("the app sets what it chooses: a file with no dark block, or a token in one mode only, is a theme", async () => {
  assert.deepEqual(await rule(":root { --accent: #fff; }"), [])
  assert.deepEqual(await rule(":root { --accent: #fff; --muted: #888; } .dark { --accent: #000; }"), [])
  assert.deepEqual(await rule(":root { --accent: #fff; } .dark { --accent: #000; --muted: #888; }"), [])
})

test("refuses a token that neither HeroUI nor the grammar publishes", async () => {
  const warnings = await rule(":root { --nv-ink: #fff; --accent: #eee; } .dark { --nv-ink: #000; --accent: #111; }")
  assert.equal(warnings.length, 2)
  assert.match(textAt(warnings, 0), /--nv-ink.*not a token HeroUI or the grammar publishes/)
})

test("refuses a selector, a property or an at-rule that is not the brand layer", async () => {
  assert.equal((await rule(".card { --accent: #fff; } :root { --accent: #fff; } .dark { --accent: #000; }")).length, 1)
  assert.equal((await rule(":root { color: red; --accent: #fff; } .dark { --accent: #000; }")).length, 1)
  assert.equal((await rule("@import \"x.css\"; :root { --accent: #fff; } .dark { --accent: #000; }")).length, 1)
})

test("only judges brand.css", async () => {
  assert.deepEqual(await rule(".card { color: red; }", FILES.module), [])
  assert.deepEqual(await rule(":root { --nv-ink: #fff; }", FILES.globals), [])
})

test("the grammar root and its family attribute are not scopes: the app sets HeroUI's tokens on :root", async () => {
  const FAMILY = '.grammar-common-root[data-grammar-family="offset-pop"]'
  for (const selector of [FAMILY, `${FAMILY}[data-grammar-theme="dark"]`, `.dark ${FAMILY}`, ".grammar-common-root"]) {
    const warnings = await rule(`${selector} { --accent: #fff; }`)
    assert.equal(warnings.length, 1, selector)
    assert.match(textAt(warnings, 0), /in brand\.css/)
  }
})

test("a compound selector of light and dark scopes is one block that sets both themes", async () => {
  const code = `
:root,
.light,
.dark { --success-soft: color-mix(in oklab, var(--success) 15%, transparent); --success-soft-foreground: var(--success); }
`
  assert.deepEqual(await rule(code), [])
})

test("a compound selector with one selector that is no theme scope is still refused", async () => {
  const warnings = await rule(":root, .card, .dark { --accent: #fff; }")
  assert.equal(warnings.length, 1)
  assert.match(textAt(warnings, 0), /in brand\.css/)
})

test("accepts every HeroUI token an app may set, the scrollbar and the information tone included", async () => {
  const tokens = ["--scrollbar", "--scrollbar-thumb", "--disabled-opacity", "--surface-shadow", "--segment", "--backdrop", "--radius", "--tooltip-delay"]
  const tones = ["success", "warning", "danger", "info"].flatMap((tone) => [`--${tone}-soft`, `--${tone}-soft-foreground`, `--${tone}-soft-hover`])
  const block = [...tokens, ...tones].map((name) => `${name}: #eee;`).join(" ")
  assert.deepEqual(await rule(`:root { ${block} } .dark { ${block} }`), [])
})

test("refuses a corner beside the one knob", async () => {
  const warnings = await rule(":root { --field-radius: 0.75rem; }")
  assert.equal(warnings.length, 1)
  assert.match(textAt(warnings, 0), /--field-radius.*one knob/)
})

test("accepts the four app brand tokens of the intent informative, and no other informative name", async () => {
  const block = ["--informative", "--informative-foreground", "--informative-soft", "--informative-soft-foreground"].map((name) => `${name}: var(--info);`).join(" ")
  assert.deepEqual(await rule(`:root { ${block} } .dark { ${block} }`), [])
  const foreign = await rule(":root { --informative-hover: #eee; }")
  assert.equal(foreign.length, 1)
  assert.match(textAt(foreign, 0), /--informative-hover.*not a token HeroUI or the grammar publishes/)
})

test("accepts the font tokens the grammar reads", async () => {
  assert.deepEqual(await rule(':root { --font-sans: "Inter Variable", ui-sans-serif, system-ui, sans-serif; --font-mono: ui-monospace, Menlo, monospace; }'), [])
  const foreign = await rule(':root { --font-display: "Inter", serif; }')
  assert.equal(foreign.length, 1)
  assert.match(textAt(foreign, 0), /--font-display.*not a token HeroUI or the grammar publishes/)
})

test("no rule of the canon refuses a brand layer that sets HeroUI's tokens, whatever the colours", async () => {
  const code = `
:root { --font-sans: "Inter Variable", ui-sans-serif, system-ui, sans-serif; --accent: #7547ff; --accent-foreground: #fff; --success-soft: #fff; --success-soft-foreground: #eee; }
.dark { --font-sans: "Inter Variable", ui-sans-serif, system-ui, sans-serif; --accent: #7547ff; --success-soft: #000; --success-soft-foreground: #111; }
`
  assert.deepEqual((await lint(code, FILES.brand)).map((warning) => `${warning.rule}: ${warning.text}`), [])
})

test("leaves a private token in brand.css and src/app/theme.css to `no-grammar-private-token`, the one finding", async () => {
  for (const file of [FILES.brand, FILES.theme, "fe/apps/web/src/app/theme.css"]) {
    const warnings = await lint(":root { --starci-core-tabs-indicator: var(--foreground); --grammar-choice-ring: var(--muted); --offset-pop-shadow: none; }", file)
    assert.deepEqual(warnings.map((warning) => warning.rule), ["starci/no-grammar-private-token", "starci/no-grammar-private-token", "starci/no-grammar-private-token"], file)
  }
})

test("accepts public theme-contract tokens in src/app/theme.css (apps/<app>/src/app/theme.css and fe/apps/<app>/src/app/theme.css)", async () => {
  const code = `
:root { color-scheme: light; --accent: #7547ff; --surface: #ffffff; --radius: 0.75rem; }
.dark { color-scheme: dark; --accent: #9b7bff; --surface: #18181b; }
`
  for (const file of [FILES.theme, "fe/apps/web/src/app/theme.css"]) {
    assert.deepEqual(await rule(code, file), [], file)
    assert.deepEqual((await lint(code, file)).map((w) => `${w.rule}: ${w.text}`), [], file)
  }
})

// -- the app palette a brand package declares ----------------------------------------------------------------------------------------------


const PALETTE_BRAND = "packages/brand/src/modules/brand/brand.css"
const palette = (t: { after: (fn: () => void) => void }, prefix = "--nivo-") => {
  const r = paletteRepo({ "packages/brand/package.json": brandManifest(prefix), "apps/web/package.json": JSON.stringify({ name: "web" }) })
  t.after(r.dispose)
  return r
}

test("the declaring package's brand.css defines palette tokens that are colours, in light and dark blocks", async (t) => {
  const r = palette(t)
  const code = `
:root, .light { --nivo-agent-blue-soft: oklch(95% 0.03 255); --nivo-person-slate-ink: #1f2937; --nivo-edge: color-mix(in oklab, var(--accent) 20%, transparent); --nivo-x: var(--nivo-agent-blue-soft); --nivo-ghost: transparent; --nivo-w: white; }
.dark { --nivo-agent-blue-soft: oklch(30% 0.06 255); --nivo-hsl: hsl(10 20% 30%); --nivo-alias: var(--accent-soft); }
`
  assert.deepEqual(await rule(code, r.at(PALETTE_BRAND)), [])
})

test("a palette token whose value is not a colour is refused", async (t) => {
  const r = palette(t)
  for (const value of ["12px", "1rem", "0.5", "bold", "var(--nope)", "var(--accent, red)", "oklch(50% 0.1 20) oklch(40% 0.1 20)", "calc(1px + 2px)", "url(x.png)"]) {
    const warnings = await rule(`:root { --nivo-edge: ${value}; }`, r.at(PALETTE_BRAND))
    assert.equal(warnings.length, 1, value)
    assert.match(textAt(warnings, 0), /--nivo-edge.*not a colour/)
  }
})

test("a name outside the prefix is still foreign, and the prefix of a package that did not declare it is the token owner's to refuse", async (t) => {
  const r = palette(t)
  assert.equal((await rule(":root { --nv-ink: #fff; }", r.at(PALETTE_BRAND))).length, 1)
  const other = r.at("apps/web/src/modules/brand/brand.css")
  assert.deepEqual(await rule(":root { --nivo-agent-blue-soft: #fff; }", other), [])
  assert.equal((await rule(":root { --nv-ink: #fff; }", other)).length, 1)
})

test("without a declared prefix every non-HeroUI token is foreign, as before", async (t) => {
  const r = paletteRepo({ "packages/brand/package.json": JSON.stringify({ name: "brand" }) })
  t.after(r.dispose)
  assert.equal((await rule(":root { --nivo-agent-blue-soft: #fff; }", r.at(PALETTE_BRAND))).length, 1)
})

test("a prefix that is badly formed or swallows a HeroUI or grammar name declares nothing and is reported", async (t) => {
  for (const prefix of ["nivo-", "--Nivo-", "--nivo", "--nivo--", "--accent-", "--grammar-", "--starci-core-", "--info-", "--success-", "--font-", "--"]) {
    const r = palette(t, prefix)
    const warnings = await rule(":root { --accent: #fff; }", r.at(PALETTE_BRAND))
    assert.equal(warnings.length, 1, prefix)
    assert.match(textAt(warnings, 0), /palette declaration is invalid.*starci\.brand\.prefix/, prefix)
  }
})
