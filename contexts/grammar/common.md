# Common

Common is the layer every grammar is drawn over. It owns every renderer, prop and anatomy, the spacing rhythm,
the size ladder, the presentation states, the four Button looks and the root mechanics, and it owns no colour: the paint is the HeroUI
tokens an app sets, or a family's optional `theme.css`.
What a grammar never changes is behaviour: role, keyboard, focus order and names ([contract](contract.md)). It paints inside its scope, and one with
custom parity also arranges, sizes and moves its own way, adds components of its own and leaves some of Common's out; its README lists both
([offset-pop](offset-pop/README.md#only-here-and-not-here)). For every component a grammar has, this file holds.

Owner of the code: `@starci/grammar src/common/**` (registry, spacing, state, the Common sheets) and the
renderers it re-exports from `src/core/<tier>`, whose folder is the tier (leaf, branch, composite, frame).

## Anatomy: wrap HeroUI once, never redraw it

Each renderer is a HeroUI component (or a composition of them) with its parts, roles, keyboard and focus kept;
no component's CSS reaches into a child component (Law 7). When a child's typography or ink adapts to its host
(`Heading` in `PaneHeader`, `Link` in `ListRow`, `Label` on a tinted `SurfaceCard` ground, `Badge` in `AgentName`),
the parent provides an internal React context (`PaneHostContext`, `LinkHostContext`, `GroundContext`, `BadgeHostContext`),
the child stamps its own `data-grammar-*` attribute and owns the rule in its own CSS section.
[heroui.md](heroui.md) lists what must stay. Common adds three things the vendor leaves
to the caller:

- **Context instead of props.** A painted surface (`SurfaceCard`, `Sidebar`, `Dialog`, `AlertDialog`, `Drawer`,
  `Popover`) opens a surface context; `SidePanel` provides `SidePanelContext` so `ListRow` owns its side-panel item radius. Fields, choice controls and `Tabs` read it to pick their look, the way HeroUI's
  own `secondary` field exists for a field inside a surface: a field parts from the ground it stands on
  ([core](core/look.md#field), [offset-pop](offset-pop/look.md#field)). The same context refuses a card inside a card: it
  throws in development (`owner: src/core/surfaceContext.tsx`). Likewise, `Board` and `BoardCardGhost` provide
  `BoardCardContext` (`owner: src/core/boardCardContext.tsx`) so `ListRow` self-stamps `data-grammar-board-card="card" | "ghost"`
  and owns the board card face in its own CSS section (Common and Offset Pop) with no look props, and `Stepper`, `Timeline`, and `StateMark` provide
  `MarkerContext` (`owner: src/core/markerContext.ts`): `IconTile` is the single owner of status marks at `item`, `row`,
  and `head` sizes (`StepMark`, `StateMark`, `Stepper`, and `Timeline` compose `IconTile`), reads `MarkerContext`, stamps
  `data-grammar-in-marker` on itself, and owns its marker look in its own CSS section (no `plate` prop, no `shape` prop;
  every tile is round). A framed composer
  (`AiChat` via `ComposerContext`, `owner: src/core/composerContext.tsx`) signals `Textarea` to stamp
  `data-grammar-in-composer` and drop its outer field chrome in its own CSS section, and a framed-ground host
  (media `Link` via `FramedGroundContext`, `owner: src/core/framedGroundContext.tsx`) signals `Image` to
  stamp `data-grammar-in-framed-ground` and own its plate-less look in its own CSS section. In graph
  diagrams, `MermaidDiagram` provides `DiagramChipContext` (`owner: src/core/diagramChipContext.tsx`) so `IconTile`
  self-stamps `data-grammar-in-diagram` and owns its diagram chip sizing without duplicate graph chip CSS, while
  `FlowLegend` kind marks use `StatusDotMark` and `FlowGraph` agent avatars use Grammar's `sm` size ramp without
  external cropping. The app
  omits these props; lint refuses a static one. Host contexts follow the same Law 7 pattern: `Footer` provides
  `LinkHostContext` (`src/core/linkHostContext.tsx`) so `Link` owns its directory and muted-footer ink/underline;
  `Badge` provides `ChipHostContext` (`src/core/hostContexts.tsx`) so `InlineStatus` inherits chip sizing;
  `ChatFrame` provides `ChatThreadContext` (`src/core/hostContexts.tsx`) so `EmptyNotice` drops its card box in a
  thread; `PaneGrid`, `Pane`, `Section`, `PrimaryRailLayout`, `DataTable` footer and `CommandPalette` provide
  `PaneHostContext` / `PaneHeadRowContext` (`src/core/paneContext.tsx`) so `PaneSection`, `Tabs`, `EmptyNotice`,
  `Pagination` and `ListBox` self-stamp (`data-grammar-pane-head`, `data-grammar-pane-host`, `data-grammar-tabs-host`)
  and own their host rules in their own CSS sections without look props or cross-component
  descendant rules; `Section` filter rows provide `SectionFilterContext` (so `Select` owns its single-line trigger
  wrapping); and row-more hosts stamp `data-grammar-row-more-host` (so `RowMore` owns its hover/focus reveal without
  cross-component CSS overrides).
- **Typed meaning instead of looks.** A command picks one of four looks (`variant`: primary, border, danger, link), a destination is an `href`, a status is a
  `PresentationState` (`neutral`, `informative`, `affirmative`, `cautionary`, `negative`, `pending`,
  `unavailable`; `owner: src/common/state.ts`). A state paints a fact authority already settled; it never
  creates one.
- **Rule stamps.** Every renderer stamps the universal rule ids it realises in `data-contract`, and every
  grammar accounts for each id as inherited or grammar-owned with evidence
  (`owner: src/common/conformance.ts`, catalogue generated from [ui](../ui/README.md)).

## Spacing: one scale, roles for gaps and levels for insets

`COMMON_SPACING_SCALE` (0 4 8 12 16 24 32; 16 is an inset, never a gap) is the only scale (`owner: src/common/spacing.ts`); a grammar does not
re-space, and a grammar stylesheet writes no length off it (`starci-grammar/spacing-scale`, run by the package's `npm test`). Common publishes the rhythm as
five gap roles, each named for the relation it separates, not for its size: `--grammar-identity-gap`,
`--grammar-inline-gap`, `--grammar-row-gap`, `--grammar-section-gap` and `--grammar-region-gap` are GAP-1 to GAP-5
(`COMMON_GAP_ROLES`). Insets are levels: `--grammar-inset` for every container, `--grammar-inset-nested` for a box
inside one, `--grammar-inset-open` for a low-density region, and `--grammar-page-inset` for the page edge, stepped by
breakpoint and owned by `Page` (which steps down to `--grammar-inset-open` automatically when `fill="container"` so bounded frames never override `--grammar-page-inset`); the card, pane and overlay tokens read `--grammar-inset`. Likewise, `Footer` owns its default group label emphasis (foreground ink, section-title size, semibold weight) without a look prop. An app names a
role on `Stack`, `Cluster` or `Grid` and never a value. Which relation a gap expresses is the choice
`space.choose.gap` in [ui/presentation](../ui/presentation.md#space), with the laws for insets; that the gap tokens
stay strictly ordered is `DNA-COMMON-RHYTHM-MONOTONIC`. Because the rhythm is a relationship, a denser rhythm changes
the values together in Common, never one of them in a grammar.

## Size and the Button looks

The shared size ladder, the corner rule, the shared measure bar track (`core/barTrack.tsx` + `common/components-bar-track.css`: `--grammar-bar-track`, `--_bar-fill` defaulting to `--accent` for measures, shared across `Progress`, `Meter`, `ProportionBar`, `SegmentBar`, `FunnelChart` and `IntervalChart`) and the four Button looks are part of every grammar's
interface, so they are stated once in [contract](contract.md#the-shared-scale). Common implements them, including the 40px control height on `TagGroup`'s trailing add control (`onAdd` + `addLabel`).

## One root

Mount exactly one grammar root (`<Grammar>GrammarRoot`) around the whole app, with the grammar stylesheet
imported once. Every overlay trigger renders inside it: `Dialog`, `AlertDialog`, `Drawer`, `Popover`,
`DropdownMenu` and the field popovers portal into the nearest root (`owner: src/core/overlayScope.tsx`), so
they keep the grammar's tokens, theme and forced-colours mapping; a trigger outside the root opens an unstyled
overlay in `<body>`. `Dialog presentation="inline"` renders the dialog panel in place without a portal, and accepts
`progress={0..1}` to scrub its inline backdrop dimming, opacity and entrance transform inside a positioned frame. Mount
exactly one `Toaster`, inside the root; it renders in place with one polite and one
assertive live region, so a second one duplicates every announcement. The root also owns client-side
navigation: it takes the app router's `navigate` and `useHref` once and mounts the vendor `RouterProvider`, so every
Grammar `href` (a `Link`, a `Button`, a `Page` breadcrumb, a `ListBox` or `Menu` item, a `DataTable` row) navigates inside the app without a reload; the app mounts no router provider of its own. This is
the only statement of these rules; grammar files and lint cite it.

## Fragment

Fragment is the Grammar's one escape hatch: a region that renders no element by default, only its children (like React's Fragment), where the app
and its fans write any markup, any class name and use any library (a graph editor, an animation library) because no Grammar component fits.
When an external region must fill its host slot (a grid cell, a flex row or a fixed-height preview frame), pass `box="fill"`: Fragment renders
a plain border-box block (`inline-size: 100%; block-size: 100%; min-width: 0`) in Grammar's own `starci-grammar-common` layer, with no paint,
inset or radius, so apps never open `@layer starci-grammar-common` in a fragment sheet. Without `box`, Fragment adds no element at all. It names
its `reason` (for the lint and the inventory), and is a last resort. The Grammar
lint reports nothing in its subtree, nor an import used only there; outside it every rule stays. The graph, chart and
video-composition libraries the Grammar wraps live in its optional exts (`core/ext/graph`, `recharts`, `remotion`), never in the core, whose motion is CSS; an app uses any other such library only inside
Fragment, and every use is listed by the Fragment inventory.

Fragment is Common's, not a grammar's: it adds no paint, so it is the same in every grammar, and its whole law (the reason, the libraries only a region may
import, who may load its stylesheet, what the stylesheet may hold) is Common's. A graph is never a Fragment: a flow, an ERD or a knowledge map is the core's graph ext
(`@starci/grammar/core/ext/graph`, [graph](../ui/components/graph.md)), drawn in the Grammar's own tokens — including `PlacedGraph` for caller-placed step graphs with height facts (`frame`, `content`, `inline`, `panel`, `stage`, `pane`), camera bridge, edge-label slots and a keyed screen-reader list (`reader`), step-card frame facts (`stepCardFrame` `isSelected`, `isDimmed`, `isPlaceholder`) and step actions, and composing core `Badge`, `InlineStatus` (via `EdgeSlotContext` when straddling a border or wire), and `Text` tones directly — and the raw toolkits (`@xyflow/react`, `reactflow`) are refused outside a region by
`starci-grammar/fragment-only-library`: an app has no reason to import them.

### The Fragment stylesheet

A region's own CSS never goes into `globals.css` (which keeps tokens only); it lives in a **Fragment stylesheet** inside an app's or package's `src/` tree:

- **Names.** `<block>.fragment.css` (`site-hero.fragment.css`) sits beside the block's TSX and is imported only by a module that renders a Grammar `Fragment`; the one
  app-wide sheet is `src/app/site.fragment.css`, beside `globals.css`, imported by the root-segment layout (`src/app/layout.tsx`, or `src/app/[locale]/layout.tsx`). Who may import
  one is `starci-grammar/fragment-css-import`, and HFS R446 lets `*.fragment.css` through as no second global sheet.
- **The prefix is the file's kebab name.** In `site-hero.fragment.css` every top-level selector starts with a class named `.site-hero`, `.site-hero-...` or `.site-hero_...`, and
  every `@keyframes`, `@property` and custom property it defines starts with `site-hero`; in `site.fragment.css` the prefix is `site`. Nothing else is allowed (stylelint
  `starci/fragment-scope`, which runs in `@starci/stylelint-canon`, the one stylelint package).
- **Look rules off, integrity rules kept.** `token-only`, `raw-brand-value`, `no-class-selector`, `spacing-scale`, `radius-role`, `breakpoint-scale` and `no-apply-raw` do not run on the
  sheet: raw lengths, hex colours and arbitrary values are the app's inside its region. `no-important`, `no-inline-lint-config`, `no-token-redefinition`, `no-grammar-private-token`,
  `source-resolves` and `no-css-module` still do.
- **No Grammar classes, stamps or private tokens.** The sheet selects no `:root`, `html`, `body`, bare element or id first, no stamp (`[data-grammar-*]`, `[data-starci-*]`, `[data-slot]`) and
  no Grammar-owned class (`.starci-*`, `.grammar-*`, `.offset-pop-*`) anywhere in a selector, and it writes or reads no Grammar token, private or published: a region's CSS never restyles a
  Grammar component, whichever grammar draws it.

**The pattern.** The block's `classNames.ts` ([FE-NAMING-3](../code/fe/naming.md)) exports the *semantic* class names of the region (`HERO_ART_CLASS_NAME = "site-hero-art"`: what the
element is, never how it looks), and the look lives in the block's `.fragment.css`, written with `@apply` or plain declarations under that class. The TSX names roles, the sheet
holds paint, and a restyle edits one file. A class-name constant of the same file that only a region reads counts as inside it, like an import used only there.

### Who judges what

All of it is the Grammar lint, `@starci/eslint-grammar`, so it holds in every grammar: `starci-grammar/fragment-has-reason` (the `reason` is a non-empty string literal),
`starci-grammar/fragment-only-library` (motion and graph libraries are imported only for use inside a region), `starci-grammar/fragment-css-import`, the exemption (no other rule reports inside
a region, nor an import whose every use is there) and the inventory of every use (`fragmentInventory`, a report and never a finding). The region detection those share (`isGrammarFragment`, the
same-file helper and constant exemption, `fragmentContext`) is Common's too (`@starci/eslint-grammar/lib/fragment.mjs`); `@starci/eslint-canon-fe` imports it for its own laws that
leave a region alone, because Common is the base and the canon its consumer. Which modules are the Grammar and which names it owns (the family registry:
`@starci/eslint-grammar/families`) is one list that the region detection, the stylelint Fragment-stylesheet law and the stylelint token vocabulary all read. The role's contract is
[ui/components/fragment](../ui/components/fragment.md).

## Idioms

An idiom is a composition of published renderers that has been chosen at least twice for the same job. A
composition seen once is not house style and is never cited as one. Take an idiom whole: half of a
relationship is a different shape.

| Idiom | When | Composition |
|---|---|---|
| Sections, not zones | One heading holds several kinds of content | One `Section` per content under the heading (a figures strip above the section it summarises, the filter row, the list or table, its caption); never a card holding them, never inner cards or a `Divider` ([ui/composition](../ui/composition.md) COLLECTION-4) |
| Full-width page sections & anchors | A page alternates top-level content regions or exposes in-page jump targets | `Section sectionRole="content" \| "callout" \| "brand"` (full-width region centred at `--starci-core-page-measure`, `overflow: visible` so sticky descendants keep sticking; adjacent `content` bands alternate automatically under `Page chrome="document"`; copy on a `callout` or `brand` band takes the band's ink by context, never a tone prop), optional `eyebrow`, and standard `id` (sticky-header scroll clearance) |
| Object actions | An object card has its ways onward | The card's one `actions` band at its foot, under its hairline |
| Neutral summary band | A region states a measure before its evidence | The first band on the secondary surface; it is a summary, never a verdict. It takes a state colour only for a proven outcome |
| Art is a band | Generated imagery belongs to a surface | Its own full-bleed band, the asset's ratio kept, no inset frame; decorative art is `aria-hidden`; standalone pictures use `Image` (`measure="full" | "compact" | "reading"`, with `caption` and `plate="none"` where needed) |
| Page eyebrow and brand callout | A page heading opens with a topic pill, or a form/editorial section carries a non-live brand context band | `PageHeader eyebrow` (data field styled in `PageHeader`'s own CSS section, no standalone `Eyebrow` component) for the pill kicker above a page heading; `Alert kind="callout" tone="accent"` (`role="note"`, `--accent-soft` / `--accent-soft-foreground`) for brand callouts, keeping meaning tones for status notices |
| Interactive video | A recording or product walkthrough needs Grammar-owned play/pause, seek, mute, captions, speed or chapter controls (or `controls={false}` for a bare ambient loop) | `Video` (`src/core/branch/Video`, `components-media.css`): native/HLS/DASH playback with Grammar-owned `IconButton` and `Slider` transport controls, optional `chapters`, `rates` and `caption`, poster cue, loading shimmer and in-place notice without exposing `className`, `style`, or look props |
| Title and one supporting line | A row, cell or surface names a thing | Title, then one muted qualifying line, stacked at the tightest gap by `Stack gap="identity"` |
| Pending is the same tree | Data is loading | The finished tree at rest: same sections, cards and row count, skeleton on every owner, never a spinner; an action that must not fire yet is disabled, not removed |
| One featured card | Peers share a view and one is recommended or chosen | Wrap that one card in `<FeaturedSurface>` (or place it in `Grid kind="featured"`), with the reason in words; `SurfaceCard` reads `FeaturedSurfaceContext` and takes no `emphasis` look prop |
| Figure and its unit | A value is read first and carries a unit (a plan's price "/tháng", a count's "người") | `Text role="figure"` (or `"display.figure"` on the site) with `unit`: Common draws the unit on the value's line, lighter (body size, muted; `.starci-core-text-unit`), the look of a figure cell's `unit`; never a second, smaller `Text` (lint `same-line-size`) |
| The lead peer's commit | Peers each have an action and the view recommends one | The recommended card's action is the view's one `primary`, chosen by one guard that picks one item (its `key` or index equal to a value chosen outside the items, CTA-6b); every other peer's action is `border` |
| The site's request form | A public site page asks the visitor to write in (contact, sign-up, quote) | A card whose one content is the `Form` with its `Button type="submit"`, beside the pitch (CARD-OBJECT case-2); in the console a form stands flat |
| Single-column form | A step asks for input | `Form`, fields in one column, the status sentence, one commit; secondary ways onward follow as text actions, never a second commit |
| Check-bullet list | A plan, feature set, rule list or fit/no-fit comparison states included or excluded points | `CheckList` (`<ul>`/`<li>` with a required round 20px Heroicons check or minus disc per item, or an included item's own `icon` on that disc for an icon bullet list, typed `items` and `tone`, automatically tightening its gap inside a `SurfaceCard` via surface context; never a `Stack` of hand-aligned icons or Unicode ticks) |
| Prose or comparison table | A table carries wrapping sentences or folds into labelled cards on a phone | `DataTable` with `isMultiline` on prose columns, `phone="cards"` for labelled phone cards, or `phone="table"` with `scrollHint` when a matrix keeps its columns and scrolls sideways |
| Carried board card | An overlay or demo reel lifts a card out of a `Board` | Pass `carriedId` on `Board` (Grammar stamps `data-grammar-board-carried` and hides the source card in place while keeping its box geometry) and draw the lifted copy with `BoardCardGhost` or `boardCardGhostHtml`; locate the source card via `boardCardOf(root, id)`, never by mutating DOM `style` |
| Featured showcase panel | A public page highlights a flagship solution, featured article or soft comparison panel | `SurfaceCard kind="spotlight"` (owns its soft ground in CSS, with optional split `media` half); never a `groundTone` or `emphasis` look prop |
| Long-form published article | A blog post, guide or help doc renders Markdown prose | `Markdown kind="article"`, which steps onto Grammar's reading type ramp (`--grammar-type-reading-*`) instead of the 14px console note scale |
| Numbered prose & legal clauses | Legal terms or a numbered editorial column | `Clause` (`kind="paragraph"` for run-in legal clauses, `kind="entry"` for a numbered reading column) paired with `Text role="lead"` and `Quote` |
| Captioned product figure | An article or doc explains a window, diagram or table | `FigureFrame` wrapping the Grammar frame with a required `caption` (and optional `label` and `source`) |
| Product changelog feed | Dated release notes grouped by week or month | `Section` with `Heading` per period and one `ChangelogEntry` per release (`date`, `dateTime`, `title`, optional `category`, `version`, `summary`, `items`) |
| Markdown & code blocks | A document renders Markdown prose, fenced code or diffs | `Markdown` (core, via shared `parseMdast` and `safeUrls`) for standard CommonMark/GFM, or `@starci/grammar/core/ext/markdown` for rich lesson/doc directives, both composing Grammar's core `MarkdownArticle` and `CodeBlock` with zero duplicate code-grid CSS |
| Outgoing bubble children | `Text`, `Badge`, `Quote`, `ReplyStrip`, `MessageActions` inside `MessageBubble`, or `ChatFrame` inside `Drawer` | `MessageBubble` provides `OutgoingBubbleContext` (`onAccent`, `isPicking`) and `Drawer` provides `DrawerChatContext`; each child self-stamps (`data-grammar-on-accent`, `data-grammar-picking`, `data-grammar-drawer-chat`) and owns its look in its own CSS section (no parent-to-child look selectors, no look props) |
| A part that looks different inside a parent | `Button` on a grey fill, `ListRow` in a list section or a pane, `Badge` or `Avatar` on a white ground, `IconTile` as a step or notice mark | The parent publishes a fact through `Stand` (`src/core/standingContext.tsx`), the child stamps its own `data-grammar-*` attribute and styles itself in its own section; a portal starts again with `StandingReset` (`SurfaceNesting host="overlay"` does it) |
| Numeric or overflow count pill | A tab, nav item, menu item, board column, icon button, ribbon, or avatar group displays a count | `Badge kind="count"` with `tone` (default `neutral`); hosts that overlap icons, sit on board headers, or fill avatar-overflow cells supply `OverlayCountContext` — never hand-styled count spans |
| Clamped prose vs quiet details | Long copy overflows a few lines, or an optional technical/evidence block hides under a quiet label | `Expandable` (`lines`, `moreLabel`, `lessLabel`) for clamped prose; `Disclosure kind="quiet"` for hidden optional or technical details |
| Sibling disclosures | A vertical stack of collapsible sections (FAQ, setup steps, settings groups) | `Section` + `Accordion` (with `allowsMultipleExpanded` for independent open/close and optional item `leading` step mark + trailing `summary`) |

## Playbook shapes

A shape is a business situation and the composition that answers it. Read in this order: name the shape and
its one outcome; then the reference, if supplied; then the idioms in the shape's order; then confirm every
renderer and prop against the installed package; then compose what remains from Common semantics.

**A reference contributes** region order, which decision dominates and what folds away. It never contributes
layout, brand, palette, type scale or anatomy: those are owned by the grammar and by [ui](../ui/README.md).
A reference that can be honoured only by breaking an idiom is evidence about the reference.

**Authority split.** Product facts and approved region order come from the product's spec; meaning from
[ui](../ui/README.md); anatomy and style from the selected grammar. A material choice whose answer is absent
from all three is asked, not invented.

| Shape | Composition |
|---|---|
| Single-offer decision page | Explanation in the primary column as bands (summary band, art band, title-and-line rows); the decision card wrapped in `<FeaturedSurface>` in the rail of `Grid kind="main-rail"` with its `actions` band; pending as the same tree |
| Multi-section overview | One `Section` per section; a `Section kind="figures"` above a section that states a measure; a `Link variant="head"` as the section `action` where it leads on; object cards only for objects |
| Sign-in | Surface header as title and line; one single-column form per step, one commit each; the way to the other journey last, as a text action |
| Settings or profile form | `Form` (server refusals in `validationErrors` by field name; `isDisabled` wraps controls in a disabled fieldset and blocks submit; `layout="inline"` aligns a single wrapping field-and-submit row) around one `Fieldset` per named group; each field carries its own label, description and error, and short fields that pair sit in a `Grid kind="form"` so a row aligns on its controls; a value the product holds is a `CopyField`; a switch applies immediately, a checkbox submits with the form; one commit after the last group |
| Destructive confirmation | Entry button `variant="danger"`; `AlertDialog` naming the consequence, dismiss first and focused, confirm last; a reversible action is not confirmed: act, then offer undo in a toast |
| Secondary task | `Drawer` (side on wide layouts, bottom on a phone) or `Dialog` when the task is short and must block the page; one overlay at a time |
| App shell | One root; `WorkspaceShell` owns the frame, the bar, the mobile drawer, `floatingLayer`, and `fullscreenLayer` (for a fullscreen dock or expanded canvas); bar controls share one height; header bars (`TopBar`, `EntryFrame`, `SiteHeader`), `Toast`, `Alert` and `CardKeyboard` provide `GroundContext` so `Button` and `IconButton` own their host-surface look in their own CSS section; one `Toaster` last in the root; the shell's meaning is in [ui](../ui/README.md) and its checks in the grammar lint |
| One question per screen | Progress from a real count; the prompt as the heading; the answer choices as the control itself (radio group or checkbox group), each choice a full-width row; one commit at the bottom, disabled until a choice exists so nothing moves; the outcome as an Alert in place above the action; an optional explanation in a bottom drawer. A wrong answer is an outcome, never a field error |
| Result | One card with the display heading, the score and its facts as real labelled values, one commit onward and a quieter way to review; an earned reward announced politely as a toast |
| Browse and pick | A labelled search field; filters as `Tabs kind="filter"`; a list box when picking is the task, a `Section kind="list"` when rows only report; pagination; pending keeps the list shape |
| Timed showcase strip | `Tabs` (secondary underline) with `advance={{ every }}` (or per-item `progress` when an external player owns the clock); the active tab's progress line follows automatically and pauses on hover, focus, hidden document, `isPaused`, and reduced motion |
| Data status of a region | Loading, forbidden, failed and empty (a signed-out viewer never reaches a region: the session gate redirects) render through the product's one status view in that region's place, inside the unchanged surface; the recipe belongs to [code/fe](../code/fe/README.md) |
| Documentation or long-form reading page | `DocsFrame` with `children` as the article and optional `navigation` (contents rail) and `aside` (on-this-page outline); narrative copy beside a wider media or summary showcase uses `Grid kind="pair" relation="narrative-media"` |
| Brand kit & example slots | Approved lockup and typography specimens use `SpecimenCard` (`kind="artwork"` with `artworkInk="dark" \| "light" \| "accent"` so the card chooses a high-contrast surface, or `kind="type"` with `glyph`, `sample`, `marks`); palette swatches painted from design tokens use `ColorSwatch` with `token="--*"` and optional `copiedLabel`; unfilled customer marks or story-card formats use `PlaceholderSlot` (`kind="mark"` or `kind="card"` with an explicit example `Badge`). |
| Numbered step sequence or repeating cycle | `StepSequence` (`relation="ordered"`, `"chained"` with connectors, per-stage `facts` and the holes between stages as `gap`, or `"cycle"` with `cycleNote` and optional `focalStepId`; a step's owner as `avatar`; the lit step of a scroll story as `currentStepId`, the others faded), composing `IconTile` (`step` arm) via `StepHostContext` on the existing place ramp (`item` 20, `row` 40, `head` 48); a standalone numbered anchor uses `IconTile step` directly |
| Opening or closing hero | `Hero` (`composite`, `NoChildren`) with typed `title`, optional `breadcrumbs`, `eyebrow`, `description`, `primaryAction`/`secondaryAction`, `note`, `supporting`, and `media`; when `media` is omitted, `Hero` centres automatically with no `align` prop; when `media` is present, it splits copy beside media on wide viewports |
| Grouped identities | `AvatarGroup` (`layout="row"` or `"grid"`, sizes `sm` 24 or `md` 40) provides `AvatarGroupContext` so each `Avatar` owns its own cluster ring, clip and danger outline without look props |
| Brand theme and custom tones | `BrandTheme` (`accent`, `scope`, `mode`, `children` — runtime tenant accent only); build-time public tokens live in `fe/apps/<app>/src/app/theme.css` per [theme-contract.md](theme-contract.md) (`GRAMMAR_THEME_CONTRACT`); `ToneSlot` takes strict `var(--token)` refs only; custom tones pass WCAG AA 4.5:1 (`checkToneContrast`); `Meter` uses brand `--accent` for measure fills while notices use meaning tones (`info`, `success`, `warning`, `danger`) |

A grammar file lists only the shapes it composes differently.

## Lint

Component-private CSS custom properties use the `--_` prefix and are declared on each owning component's base root selector so ancestor inheritance cannot feed them. The Grammar publishes no private theme hook: an app themes through [theme-contract](theme-contract.md).

`@starci/eslint-grammar` (`grammarConfig`) holds every Grammar API check: renderer use, anatomy, composition, spacing, size, states, Fragment, and the vendor and
grammar boundaries. It judges what Common owns, so it holds in every grammar, the family is the one `hfs.json` selects, and no grammar can turn a check off
or weaken it.
