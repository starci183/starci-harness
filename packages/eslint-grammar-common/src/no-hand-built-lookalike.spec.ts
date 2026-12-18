/**
 * Twin tests for `no-hand-built-lookalike`:
 * blocks TSX & `classNames.ts` hand-built lookalikes of `IconTile`, `Badge`, `Avatar`, `SurfaceCard`, and `Tabs`
 * everywhere in product source, including inside `<Fragment reason>` regions.
 * Plain layout boxes without tint or radius pass.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, slotTester } from "../../eslint-canon-fe/fixtures/typed/tester.ts"
import { COUNTING, rules as publishedRules } from "./index.ts"
import { noHandBuiltLookalike, recommended, rules } from "./no-hand-built-lookalike.ts"

const BLOCK = at("apps/web/src/components/blocks/Sample/component.tsx")
const CLASS_NAMES = at("apps/web/src/components/blocks/Sample/classNames.ts")
const SCRIPT = at("scripts/build.tsx")

test("the law publishes one error-level rule, not in COUNTING, and active inside Fragment", () => {
  assert.deepEqual(Object.keys(rules), ["no-hand-built-lookalike"])
  assert.deepEqual(recommended, { "starci-grammar/no-hand-built-lookalike": "error" })
  assert.equal(COUNTING["starci-grammar/no-hand-built-lookalike"], undefined)
  assert.ok(publishedRules["no-hand-built-lookalike"])
})

test("no-hand-built-lookalike: IconTile (TSX and classNames.ts)", () => {
  slotTester().run("no-hand-built-lookalike", noHandBuiltLookalike, {
    valid: [
      // Plain layout boxes without tint or radius MUST pass
      { filename: BLOCK, code: "export const A = () => <div className=\"flex size-11 items-center justify-center\"><svg /></div>" },
      { filename: BLOCK, code: "export const A = () => <div className=\"flex size-11 items-center justify-center bg-surface-secondary\"><svg /></div>" },
      { filename: BLOCK, code: "export const A = () => <div className=\"flex items-center justify-center rounded-xl bg-surface-secondary\"><svg /></div>" },
      // Box with two children (not a single icon)
      { filename: BLOCK, code: "export const A = () => <div className=\"flex size-11 items-center justify-center rounded-xl bg-surface-secondary\"><svg /><span>Hi</span></div>" },
      // Grammar IconTile itself
      { filename: BLOCK, code: "import { IconTile } from \"@starci/grammar/common\"; export const A = () => <IconTile icon={HeroUsers} tone=\"accent\" size=\"row\" />" },
      // Tiny status dot in classNames.ts (no centering)
      { filename: CLASS_NAMES, code: "export const DOT = \"size-2 rounded-full bg-accent\"" },
      // Plain layout box in classNames.ts (no tint, no radius)
      { filename: CLASS_NAMES, code: "export const FRAME = \"mx-auto flex w-full max-w-6xl items-center justify-center\"" },
      // Non-product script file
      { filename: SCRIPT, code: "export const A = () => <div className=\"flex size-11 items-center justify-center rounded-xl bg-surface-secondary\"><svg /></div>" },
    ],
    invalid: [
      // Inline box with tinted bg + radius + fixed size + 1 Hero icon child
      {
        filename: BLOCK,
        code: "export const A = () => <div className=\"flex size-11 items-center justify-center rounded-xl bg-surface-secondary text-accent\"><HeroUsers /></div>",
        errors: [{ messageId: "iconTile" }],
      },
      // w-* h-* fixed size + <svg> child
      {
        filename: BLOCK,
        code: "export const A = () => <span className=\"inline-flex w-10 h-10 items-center justify-center rounded-full bg-info-soft\"><svg /></span>",
        errors: [{ messageId: "iconTile" }],
      },
      // Same-file const className + Grammar <Icon /> child
      {
        filename: BLOCK,
        code: "const TILE = \"flex size-12 items-center justify-center rounded-lg bg-accent/10\"; export const A = () => <div className={TILE}><Icon name=\"check\" /></div>",
        errors: [{ messageId: "iconTile" }],
      },
      // Expression {icon} child
      {
        filename: BLOCK,
        code: "export const A = ({ icon }: { icon: React.ReactNode }) => <div className=\"flex size-10 items-center justify-center rounded-full bg-surface-secondary\">{icon}</div>",
        errors: [{ messageId: "iconTile" }],
      },
      // classNames.ts constant matching .site-company-team-tile / .site-bento-tile
      {
        filename: CLASS_NAMES,
        code: "export const TILE = \"flex size-11 items-center justify-center rounded-xl bg-surface-secondary text-accent\"",
        errors: [{ messageId: "iconTile" }],
      },
    ],
  })
})

test("no-hand-built-lookalike: Badge (TSX and classNames.ts)", () => {
  slotTester().run("no-hand-built-lookalike", noHandBuiltLookalike, {
    valid: [
      // Missing rounded-full
      { filename: BLOCK, code: "export const A = () => <span className=\"rounded-md bg-background px-2 py-0.5 text-xs text-muted\">New</span>" },
      // Missing padding
      { filename: BLOCK, code: "export const A = () => <span className=\"rounded-full bg-background text-xs text-muted\">New</span>" },
      // Missing small text
      { filename: BLOCK, code: "export const A = () => <span className=\"rounded-full bg-background px-3 py-1 text-base text-muted\">New</span>" },
      // Missing bg and border (plain layout span)
      { filename: BLOCK, code: "export const A = () => <span className=\"rounded-full px-2 py-0.5 text-xs text-muted\">New</span>" },
      // Grammar Badge itself
      { filename: BLOCK, code: "import { Badge } from \"@starci/grammar/common\"; export const A = () => <Badge tone=\"info\">New</Badge>" },
    ],
    invalid: [
      // Known lookalike pattern: .site-company-journey-badge (Scenario 1)
      {
        filename: BLOCK,
        code: "export const A = () => <span className=\"starci-type-badge rounded-full bg-background px-2 py-0.5 text-muted\">2025</span>",
        errors: [{ messageId: "badge" }],
      },
      // Bordered pill with text-xs: .site-bento-chip
      {
        filename: BLOCK,
        code: "export const A = () => <span className=\"rounded-full border border-border bg-background px-3 py-1.5 text-xs shadow-sm\">Live</span>",
        errors: [{ messageId: "badge" }],
      },
      // Border-only pill
      {
        filename: BLOCK,
        code: "export const A = () => <span className=\"inline-flex items-center rounded-full border border-border px-2.5 py-0.5 text-xs\">Beta</span>",
        errors: [{ messageId: "badge" }],
      },
      // classNames.ts constant
      {
        filename: CLASS_NAMES,
        code: "export const BADGE = \"inline-flex items-center rounded-full bg-info-soft px-2 py-0.5 text-xs text-info-soft-foreground\"",
        errors: [{ messageId: "badge" }],
      },
    ],
  })
})

test("no-hand-built-lookalike: Avatar (round image crop & circular initials box)", () => {
  slotTester().run("no-hand-built-lookalike", noHandBuiltLookalike, {
    valid: [
      // Rectangular image
      { filename: BLOCK, code: "export const A = () => <img src=\"/hero.webp\" alt=\"\" className=\"w-full rounded-xl object-cover\" />" },
      // Grammar Avatar itself
      { filename: BLOCK, code: "import { Avatar } from \"@starci/grammar/common\"; export const A = () => <Avatar name=\"An Nguyen\" />" },
      // Grammar Image itself
      { filename: BLOCK, code: "import { Image } from \"@starci/grammar/common\"; export const A = () => <Image src=\"/x.png\" alt=\"\" />" },
      // Plain circular box with long text (not initials)
      { filename: BLOCK, code: "export const A = () => <div className=\"flex size-24 items-center justify-center rounded-full bg-surface-secondary\">Long sentence here</div>" },
    ],
    invalid: [
      // Round <img> crop
      {
        filename: BLOCK,
        code: "export const A = () => <img src=\"/u.jpg\" alt=\"An\" className=\"size-10 rounded-full object-cover\" />",
        errors: [{ messageId: "avatar" }],
      },
      // Round overflow-hidden wrapper around <img>
      {
        filename: BLOCK,
        code: "export const A = () => <div className=\"size-10 overflow-hidden rounded-full\"><img src=\"/u.jpg\" alt=\"An\" /></div>",
        errors: [{ messageId: "avatar" }],
      },
      // Circular initials box
      {
        filename: BLOCK,
        code: "export const A = () => <span className=\"inline-flex size-9 items-center justify-center rounded-full bg-surface-secondary text-xs font-medium\">AN</span>",
        errors: [{ messageId: "avatar" }],
      },
      // Scenario 2: rounded initials box with initialsOf(...)
      {
        filename: BLOCK,
        code: "export const A = ({ card }: { card: { title: string } }) => <span className=\"flex size-11 items-center justify-center rounded-xl bg-surface-secondary text-accent\">{initialsOf(card.title)}</span>",
        errors: [{ messageId: "avatar" }],
      },
      // classNames.ts round image crop
      {
        filename: CLASS_NAMES,
        code: "export const AVATAR = \"size-10 rounded-full object-cover\"",
        errors: [{ messageId: "avatar" }],
      },
    ],
  })
})

test("no-hand-built-lookalike: SurfaceCard (bordered/shadowed surface + padding + heading)", () => {
  slotTester().run("no-hand-built-lookalike", noHandBuiltLookalike, {
    valid: [
      // Plain padded layout box with heading (no border, no shadow) MUST pass
      { filename: BLOCK, code: "export const A = () => <div className=\"p-6\"><h2>Overview</h2><p>Body</p></div>" },
      // Section with single-edge top divider (border-t is NOT a full card border) MUST pass
      { filename: BLOCK, code: "export const A = () => <section className=\"border-t border-separator py-8\"><h2>Details</h2></section>" },
      // Bordered box with no heading
      { filename: BLOCK, code: "export const A = () => <div className=\"rounded-xl border border-border bg-surface p-4\"><p>Note</p></div>" },
      // Bordered box with no padding
      { filename: BLOCK, code: "export const A = () => <div className=\"rounded-xl border border-border bg-surface\"><h3>Title</h3></div>" },
      // Grammar SurfaceCard itself
      { filename: BLOCK, code: "import { SurfaceCard } from \"@starci/grammar/common\"; export const A = () => <SurfaceCard label=\"Revenue\"><p>100</p></SurfaceCard>" },
    ],
    invalid: [
      // Bordered surface + padding + h3
      {
        filename: BLOCK,
        code: "export const A = () => <div className=\"rounded-xl border border-border bg-surface p-6\"><h3>Team</h3><p>Scope</p></div>",
        errors: [{ messageId: "surfaceCard" }],
      },
      // Shadowed surface + padding + nested header h2
      {
        filename: BLOCK,
        code: "export const A = () => <article className=\"rounded-2xl bg-surface p-5 shadow-sm\"><header><h2>Featured</h2></header><p>Body</p></article>",
        errors: [{ messageId: "surfaceCard" }],
      },
      // classNames.ts surface card constant
      {
        filename: CLASS_NAMES,
        code: "export const CARD = \"rounded-xl border border-border bg-surface p-6 shadow-sm\"",
        errors: [{ messageId: "surfaceCard" }],
      },
    ],
  })
})

test("no-hand-built-lookalike: Tabs (row of buttons with active underline or fill)", () => {
  slotTester().run("no-hand-built-lookalike", noHandBuiltLookalike, {
    valid: [
      // Plain row of action buttons with identical classes and no tab semantics
      { filename: BLOCK, code: "export const A = () => <div className=\"flex gap-2\"><button type=\"button\" className=\"px-3 py-1\">Save</button><button type=\"button\" className=\"px-3 py-1\">Cancel</button></div>" },
      // Single toggle button (not a row of tabs)
      { filename: BLOCK, code: "export const A = ({ on }: { on: boolean }) => <div><button type=\"button\" aria-pressed={on} className={on ? \"bg-accent\" : \"bg-transparent\"}>Mute</button></div>" },
      // Grammar Tabs itself
      { filename: BLOCK, code: "import { Tabs } from \"@starci/grammar/common\"; export const A = () => <Tabs label=\"Views\" items={[{ id: \"a\", label: \"A\" }]} selectedKey=\"a\" />" },
    ],
    invalid: [
      // Known lookalike: role="tablist" + mapped <button role="tab" aria-selected> (SiteHomeSetupWays / SiteHomeToolReel)
      {
        filename: BLOCK,
        code: "export const A = ({ tabs, active }: { tabs: string[]; active: number }) => <div role=\"tablist\">{tabs.map((tab, i) => <button key={tab} type=\"button\" role=\"tab\" aria-selected={i === active}>{tab}</button>)}</div>",
        errors: [{ messageId: "tabs" }],
      },
      // Mapped buttons with conditional active underline (border-b-2)
      {
        filename: BLOCK,
        code: "export const A = ({ items, active }: { items: string[]; active: number }) => <div className=\"flex gap-4\">{items.map((x, i) => <button key={x} type=\"button\" className={i === active ? \"border-b-2 border-accent pb-2\" : \"border-b-2 border-b-transparent pb-2\"}>{x}</button>)}</div>",
        errors: [{ messageId: "tabs" }],
      },
      // Mapped buttons with conditional active fill (bg-surface)
      {
        filename: BLOCK,
        code: "export const A = ({ items, active }: { items: string[]; active: number }) => <nav className=\"flex gap-1\">{items.map((x, i) => <button key={x} type=\"button\" className={i === active ? \"rounded-md bg-surface px-3 py-1.5\" : \"px-3 py-1.5\"}>{x}</button>)}</nav>",
        errors: [{ messageId: "tabs" }],
      },
      // Static sibling buttons where one has active underline and the other does not
      {
        filename: BLOCK,
        code: "export const A = () => <div className=\"flex gap-4\"><button type=\"button\" className=\"border-b-2 border-accent pb-2\">Overview</button><button type=\"button\" className=\"pb-2\">Settings</button></div>",
        errors: [{ messageId: "tabs" }],
      },
    ],
  })
})

test("no-hand-built-lookalike runs inside <Fragment reason> (published plugin rule is NOT exempted)", () => {
  const published = publishedRules["no-hand-built-lookalike"]
  assert.ok(published)
  slotTester().run("no-hand-built-lookalike", published, {
    valid: [
      // Plain layout box inside Fragment still passes
      {
        filename: BLOCK,
        code: "import { Fragment } from \"@starci/grammar/common\"; export const A = () => <Fragment reason=\"external: Demo\"><div className=\"flex gap-4\"><p>Hello</p></div></Fragment>",
      },
    ],
    invalid: [
      // Badge inside Fragment is caught
      {
        filename: BLOCK,
        code: "import { Fragment } from \"@starci/grammar/common\"; export const A = () => <Fragment reason=\"external: Demo\"><span className=\"rounded-full bg-background px-2 py-0.5 text-xs\">2025</span></Fragment>",
        errors: [{ messageId: "badge" }],
      },
      // IconTile inside Fragment is caught
      {
        filename: BLOCK,
        code: "import { Fragment } from \"@starci/grammar/common\"; export const A = () => <Fragment reason=\"external: Demo\"><div className=\"flex size-11 items-center justify-center rounded-xl bg-surface-secondary\"><HeroUsers /></div></Fragment>",
        errors: [{ messageId: "iconTile" }],
      },
      // Tabs inside Fragment is caught
      {
        filename: BLOCK,
        code: "import { Fragment } from \"@starci/grammar/common\"; export const A = ({ tabs, active }: { tabs: string[]; active: number }) => <Fragment reason=\"external: Demo\"><div role=\"tablist\">{tabs.map((t, i) => <button key={t} type=\"button\" role=\"tab\" aria-selected={i === active}>{t}</button>)}</div></Fragment>",
        errors: [{ messageId: "tabs" }],
      },
    ],
  })
})
