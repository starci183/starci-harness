import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import type { TestContext } from "node:test"
import { FILES, lintRule, textAt } from "./testing.ts"

const REGION = "apps/landing/src/components/blocks/SiteDemo/site-demo.fragment.css"
const rule = (code: string, file = REGION) => lintRule("no-hand-built-lookalike", code, file)

// -- Positive specs: all 28 known landing lookalikes from app-compliance.md §3c (CSS-detectable 22) --

test("flags the 5 known IconTile / tile lookalikes from app-compliance.md §3c", async () => {
  const cases: [string, RegExp][] = [
    [
      ".site-company-team-tile { @apply flex size-11 items-center justify-center rounded-xl bg-surface-secondary text-accent; }",
      /`IconTile`/,
    ],
    [
      ".site-job-console-step-tile { @apply flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-foreground; }",
      /`IconTile`/,
    ],
    [
      ".site-bento-glyph { @apply relative flex size-20 items-center justify-center rounded-2xl bg-background text-accent shadow-lg [&_svg]:size-8; }",
      /`IconTile`/,
    ],
    [
      ".site-bento-tile { @apply relative flex flex-col md:min-h-[20rem] overflow-hidden rounded-3xl border border-border p-6 lg:p-8; }",
      /`SurfaceCard`/,
    ],
    [
      ".site-home-setup-reel-tile { @apply absolute flex items-center gap-2.5 whitespace-nowrap rounded-xl border border-border bg-background px-3.5 py-2.5 shadow-lg; }",
      /`SurfaceCard`/,
    ],
  ]
  for (const [css, expected] of cases) {
    const found = await rule(css)
    assert.equal(found.length, 1, css)
    assert.match(textAt(found, 0), expected, css)
  }
})

test("flags the 5 real Badge lookalikes from app-compliance.md §3c", async () => {
  const cases = [
    ".site-company-journey-badge { @apply rounded-full bg-background px-2 py-0.5 text-muted; }",
    ".site-brand-page-on-dark-badge { @apply inline-flex w-fit rounded-full bg-background p-0.5; }",
    ".site-bento-pill { @apply rounded-full bg-accent px-3 py-1 text-accent-foreground; }",
    ".site-bento-chip { @apply rounded-full border border-border bg-background px-3 py-1.5 shadow-sm; }",
    ".site-audience-solutions-chip { @apply rounded-full bg-background px-3 py-1.5; }",
  ]
  for (const css of cases) {
    const found = await rule(css)
    assert.equal(found.length, 1, css)
    assert.match(textAt(found, 0), /`Badge`/, css)
  }
})

test("flags the 4 real hand-built Tabs families from app-compliance.md §3c", async () => {
  const timedTabs = `
.site-home-setup-ways-tabs { @apply flex w-max gap-1 px-3 pt-2; }
.site-home-setup-ways-tab-on { @apply relative flex h-10 flex-none cursor-pointer items-center px-3 pb-1 font-medium text-foreground; }
.site-home-setup-ways-tab-bar { @apply absolute inset-x-3 bottom-0 h-0.5 overflow-hidden rounded-full bg-surface-tertiary; }
`
  const timedFound = await rule(timedTabs, "apps/landing/src/features/overlays/SiteHomeSetupWays/site-home-setup-ways.fragment.css")
  assert.equal(timedFound.length, 1)
  assert.match(textAt(timedFound, 0), /`Tabs`/)

  const toolReelTabs = `
.site-home-tool-reel-tab-on { @apply relative flex h-10 flex-none cursor-pointer items-center px-3 pb-1 font-medium text-foreground; }
.site-home-tool-reel-tab-bar { @apply absolute inset-x-3 bottom-0 h-0.5 overflow-hidden rounded-full bg-surface-tertiary; }
`
  const toolReelFound = await rule(toolReelTabs, "apps/landing/src/features/overlays/SiteHomeToolReel/site-home-tool-reel.fragment.css")
  assert.equal(toolReelFound.length, 1)
  assert.match(textAt(toolReelFound, 0), /`Tabs`/)

  const inboxTab =
    ".landing-site-home-reel-inbox-tab-on { @apply relative flex h-[2.375rem] items-center gap-1.5 whitespace-nowrap font-medium text-accent-soft-foreground after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-accent after:content-['']; }"
  const inboxFound = await rule(inboxTab)
  assert.equal(inboxFound.length, 1)
  assert.match(textAt(inboxFound, 0), /`Tabs`/)

  const runTab =
    ".landing-site-home-reel-run-tab-on { @apply relative flex h-[2.375rem] items-center whitespace-nowrap font-medium text-accent-soft-foreground after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-accent after:content-['']; }"
  const runFound = await rule(runTab)
  assert.equal(runFound.length, 1)
  assert.match(textAt(runFound, 0), /`Tabs`/)
})

test("flags all 7 SurfaceCard lookalikes from app-compliance.md §3c", async () => {
  const cases = [
    ".site-company-team-card { @apply flex flex-1 flex-col gap-2 rounded-2xl border border-border bg-background p-5; }",
    ".site-slots-card { @apply flex flex-col gap-3 rounded-3xl border border-dashed border-border bg-background p-6; }",
    ".site-home-finish-card { @apply grid items-center gap-8 rounded-3xl border border-border bg-surface p-6 md:p-10; }",
    ".site-audience-quotes-card { @apply flex flex-col gap-3 rounded-3xl border border-border bg-background p-6 lg:p-8; }",
    ".site-resources-blog-featured-card { @apply grid overflow-hidden rounded-3xl border border-border bg-background md:grid-cols-2; }",
    ".site-company-chain-card { @apply relative flex flex-col gap-2 rounded-2xl border p-5; }",
    ".site-company-hero-card { @apply overflow-hidden rounded-2xl border border-border bg-background shadow-sm; }",
  ]
  for (const css of cases) {
    const found = await rule(css)
    assert.equal(found.length, 1, css)
    assert.match(textAt(found, 0), /`SurfaceCard`/, css)
  }
})

test("flags Avatar, Quote and DataTable lookalikes via @apply", async () => {
  const avatarImg = await rule(".site-demo-avatar { @apply size-10 rounded-full object-cover; }")
  assert.equal(avatarImg.length, 1)
  assert.match(textAt(avatarImg, 0), /`Avatar`/)

  const avatarInitials = await rule(
    ".landing-site-home-reel-inbox-initials { @apply grid size-9 flex-none place-items-center rounded-full border border-border bg-surface-secondary text-xs font-medium text-foreground; }",
  )
  assert.equal(avatarInitials.length, 1)
  assert.match(textAt(avatarInitials, 0), /`Avatar`/)

  const quote = await rule(
    ".site-company-story-kicker { @apply mt-10 rounded-3xl border-l-4 border-accent bg-surface-secondary px-6 py-8; }",
  )
  assert.equal(quote.length, 1)
  assert.match(textAt(quote, 0), /`Quote`/)

  const table = await rule(
    ".landing-site-legal-table-table { @apply w-full min-w-[28rem] border-collapse text-left; }",
  )
  assert.equal(table.length, 1)
  assert.match(textAt(table, 0), /`DataTable`/)
})

// -- Positive specs: plain CSS declarations for all 7 patterns --

test("flags all 7 lookalike patterns when written with plain CSS declarations", async () => {
  const cases: [string, RegExp][] = [
    [
      ".site-demo-tile { display: flex; width: 44px; height: 44px; align-items: center; justify-content: center; border-radius: 12px; background: var(--surface-secondary); }",
      /`IconTile`/,
    ],
    [
      ".site-demo-badge { border-radius: 9999px; background-color: var(--accent); padding: 4px 12px; }",
      /`Badge`/,
    ],
    [
      ".site-demo-avatar { width: 40px; height: 40px; border-radius: 50%; object-fit: cover; }",
      /`Avatar`/,
    ],
    [
      ".site-demo-card { border-radius: 16px; border: 1px solid var(--border); background: var(--background); padding: 20px; }",
      /`SurfaceCard`/,
    ],
    [
      ".site-demo-tab-active { display: inline-flex; align-items: center; height: 40px; cursor: pointer; font-weight: 500; border-bottom: 2px solid var(--accent); }",
      /`Tabs`/,
    ],
    [
      ".site-demo-quote { border-left: 4px solid var(--accent); padding-left: 16px; }",
      /`Quote`/,
    ],
    [
      ".site-demo-table { width: 100%; border-collapse: collapse; }",
      /`DataTable`/,
    ],
  ]
  for (const [css, expected] of cases) {
    const found = await rule(css)
    assert.equal(found.length, 1, css)
    assert.match(textAt(found, 0), expected, css)
  }
})

// -- Negative specs: 0 false positives on plain layout wrappers, decorative dots, external mockups --

test("allows plain layout wrappers (including the 6 non-visual entries from §3c)", async () => {
  const css = `
.site-story-page-hero-chip { @apply inline-flex items-center gap-1.5; }
.site-pricing-ladder-chips { @apply min-w-0; }
.site-home-case-tabs { @apply mt-8 max-w-[70rem]; }
.site-home-finish-quote { @apply mx-auto flex max-w-3xl items-start gap-5; }
.site-audience-quotes-quote { @apply text-accent-soft-foreground; }
.site-solution-table-wrap { @apply inline-block whitespace-normal align-top; }
.site-solution-table-desktop { @apply hidden md:block; }
.site-own-region { display: block; box-sizing: border-box; min-width: 0; inline-size: 100%; block-size: 100%; }
.site-demo-fill { display: flex; flex-direction: column; flex: 1 1 0%; min-height: 0; }
`
  assert.deepEqual(await rule(css), [])
})

test("allows decorative dots, uncentered rings, standalone progress bars, single-side dividers and image-only frames", async () => {
  const css = `
.site-demo-dot { @apply size-2 shrink-0 rounded-full bg-accent; }
.site-demo-ring { @apply absolute -top-3.5 -left-3.5 size-7 rounded-full bg-accent/25; }
.site-demo-track { @apply h-2 overflow-hidden rounded-full bg-surface-secondary; }
.site-demo-fill { @apply h-full rounded-full bg-accent; }
.site-demo-divider { @apply border-t border-border pt-4; }
.site-demo-toc { @apply hidden lg:flex flex-col gap-3 border-l border-border pl-4; }
.site-demo-toc-link { @apply -ml-px flex gap-2 border-l-2 border-transparent py-1.5 pl-4 text-muted; }
.site-demo-picture { @apply overflow-hidden rounded-3xl shadow-xl shadow-accent-soft; }
.site-demo-search { @apply ml-3 flex h-9 max-w-[26.25rem] flex-1 items-center gap-2 rounded-full border border-border pr-1.5 pl-3.5 text-muted; }
.site-demo-speeds { @apply flex flex-none gap-0.5 rounded-full border border-border p-[0.1875rem]; }
.site-demo-phone-count { @apply absolute -top-1 -right-1 grid h-3.5 min-w-3.5 place-items-center rounded-full border-[1.5px] border-background bg-accent px-[0.1875rem] text-[0.5rem]; }
@keyframes site-demo-pulse { from { opacity: 0.4; } to { opacity: 1; } }
`
  assert.deepEqual(await rule(css), [])
})

test("allows genuine external third-party product mockups (Zalo/Mail tokens and ChatGPT Scenario 8)", async () => {
  const externalCss = `
.site-demo-tool-phone {
  --site-demo-tool-phone-zalo-head: linear-gradient(90deg, #277BFF 0%, #00BBFA 100%);
  --site-demo-tool-phone-mail-ground: #FFFFFF;
}
.site-demo-chatgpt { --chatgpt-ink: #0d0d0d; display: flex; font: 16px/1.5 ui-sans-serif, system-ui, sans-serif; color: var(--chatgpt-ink); }
.site-demo-chatgpt-rail { width: 48px; flex: none; background: #f9f9f9; border-right: 1px solid #e5e5e5; }
.site-demo-chat-bubble { background: #f4f4f4; border-radius: 18px; }
`
  assert.deepEqual(await rule(externalCss), [])
})

test("does not run on non-fragment stylesheets (globals.css, brand.css, plain css)", async () => {
  const tile = ".site-demo-tile { @apply flex size-11 items-center justify-center rounded-xl bg-surface-secondary; }"
  assert.deepEqual(await rule(tile, FILES.globals), [])
  assert.deepEqual(await rule(tile, FILES.brand), [])
  assert.deepEqual(await rule(tile, FILES.css), [])
})

test("leaves a sheet whose Fragments all draw another company's product, and judges every other one", async (t: TestContext) => {
  const dir = mkdtempSync(join(tmpdir(), "stylelint-owner-"))
  t.after(() => { rmSync(dir, { recursive: true, force: true }) })
  const sheet = (name: string, modules: Record<string, string>) => {
    const file = join(dir, "apps/web/src/components/blocks", name, "parcel-desk.fragment.css")
    mkdirSync(dirname(file), { recursive: true })
    for (const [module, text] of Object.entries(modules)) writeFileSync(join(dirname(file), module), text)
    return rule(".parcel-desk .parcel-dialog { border: 1px solid #ccc; border-radius: 12px; padding: 16px; }", file)
  }
  const drawn = (...reasons: string[]) => ['import "./parcel-desk.fragment.css"', ...reasons.map((reason) => `export const A = () => <GrammarFragment id="a" reason=${reason}><div /></GrammarFragment>`)].join("\n")
  assert.equal((await sheet("Vendor", { "component.tsx": drawn('"external: Parcel Desk"', '"external: Parcel Desk"') })).length, 0)
  assert.equal((await sheet("Own", { "component.tsx": drawn('"own: the seat map"') })).length, 1, "the app's own drawing")
  assert.equal((await sheet("Mixed", { "component.tsx": drawn('"external: Parcel Desk"', '"own: the seat map"') })).length, 1, "one reason of its own")
  assert.equal((await sheet("Second", { "component.tsx": drawn('"external: Parcel Desk"'), "other.tsx": drawn('"own: the seat map"') })).length, 1, "a second module that imports it")
  assert.equal((await sheet("Computed", { "component.tsx": drawn("{reason}") })).length, 1, "a computed reason")
  assert.equal((await sheet("Said", { "component.tsx": 'import "./parcel-desk.fragment.css"\n// <Fragment reason="external: Parcel Desk">\nexport const A = null' })).length, 1, "a comment says nothing")
  assert.equal((await sheet("Beside", { "component.tsx": 'export const A = () => <Fragment reason="external: Parcel Desk" />' })).length, 1, "a module that does not import the sheet")
})
