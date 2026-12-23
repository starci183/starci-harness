# Page header

Contract: [Page](../../grammars/contract.md#page), [Section](../../grammars/contract.md#section). Vendor: [Tabs](../../vendor/heroui.md#tabs),
[small members](../../vendor/heroui.md#small-members) (Breadcrumbs, Separator).

## Job
Name **one page**: where it sits (the trail), what it is (the page heading, its mark, status and summary), what the
reader can do to it (the page's commands) and which of its views shows (the page tabs), on one band above the
content (HIERARCHY-3: header first). A route page is one `Page`: that band full width, then the page body in the
page measure and gutter, the band and the body's sections a region step apart.

## The trail on a phone
A trail too long for one line folds its middle into "...": the parent stays whole, the way back, and only the page's own name may end in an ellipsis. The app passes the whole trail.

## Choose

Choice `page-header.choose.head`: what heads the content. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| auth | a sign-in, sign-up, password or auth callback page, mounted only under the auth route group `(auth)` whose own layout draws the auth frame | no `Page`: the auth frame is the page frame, and the page draws its card into it | lint `starci-grammar/route-page-is-one-page` |
| segment | the routes of one subject switched by page tabs (an instance's setup, settings, logs), each tab its own route | the segment's `layout` draws the one `Page` of every route under it: its owner, its pure half or its one root block draws `Page` with `header` and `header.tabs` as link tabs (items with `href`), the routed page as its body. Nothing sits beside that `Page`: the head goes into `header`, never a hand-drawn head beside it. The page owners under it draw body content only and no `Page` | lint `starci-grammar/route-page-is-one-page` |
| page | the top of a route page | exactly one `Page` with `header` (the page header as data) and the page's `measure`; the page's content is its children. The page owner draws it, its pure half does, or, when client data builds the header a server owner may not, the one connected block the owner renders as its root does, the owner's content passed as that block's `children` and through its own Base to the Page body ([FE-FUNCTION-2](../../code/fe/function.md); one level: a block it relays to does not count). Nothing sits beside the `Page`, no second `Page` sits inside it, and the page owner never draws a page head or container of its own; a workbench is such a page; a layout frame draws no page head except the segment `Page` above. A page owner that draws no UI (it only redirects, calls `notFound()` or returns null) draws no `Page` | lint `starci-grammar/route-page-is-one-page`, `starci-grammar/no-hand-rolled-page-header`; `DNA-COMMON-PAGE-HEADER-FIRST`, `DNA-COMMON-PAGE-HEADER-ONE-H1` |
| panes | a tabbed app page whose body is panes (an instance's setup, a dossier browser, a chat) | `Page chrome="panes"`: the header band (with its `tabs` or without) or the trail alone, then exactly one `PaneGrid` attached to the band's separator, full width and to the viewport bottom, with no card, radius or gap. The header takes the inset 12 at every width, so its title, its first tab and the pane content share one edge. The tab line is the only line between the tabs and the grid; the grid's dividers run its full height. A routed tab renders its own `PaneGrid` inside a `flush` pane of that grid | lint `starci-grammar/pane-grid-page`; `DNA-COMMON-PAGE-PANES-FLUSH` |
| app-surface | a single editor or canvas that fills the viewport below the chrome, edge to edge | `Page chrome="bleed"`: no inline gutter, no block padding, no clip, the body is the viewport height left below the trail or the band (its `minHeight` is the floor on a short window), so the surface in it fills the region. Its `header` is the trail alone (`{ breadcrumbs }`, no heading band) or, when the page has a heading or tabs, the band (`title` given) | `DNA-COMMON-PAGE-BLEED-BODY` |
| document | a long scrolling page of a public site (a landing, pricing, a legal page): sections of their own measure stacked down the document, no app chrome | `Page chrome="document"`: the body is as tall as its content and never clips, no gutter, no block padding, no measure; `header` is none, the trail alone or a band. With no `header` the page draws no box (`display: contents`, only a plain wrapper with no role, landmark tag or aria name; any element with one is a neutral block), so it lays out as the same children with no Page; under a band or the trail the body is one plain block a region step below it | `DNA-COMMON-PAGE-DOCUMENT-BODY` |
| no-band | the top of a route page with nothing to head (a landing hero) | `Page` without `header`: the body starts one region step down | `DNA-COMMON-PAGE-BODY-GAP` |
| hero | an opening or closing statement with optional `eyebrow?: string`, display heading, supporting copy, actions, and optional media | `Hero` (`eyebrow?: string`, `title`, `description`, `actions`, optional `media`, `breadcrumbs`; `PageHeader` also accepts `eyebrow?: string`): auto-centres when `media` is absent and splits into two tracks when `media` is present; never takes an `align` prop | type: no `align` or look props (`NoChildren`); `DNA-COMMON-ONE-ACCENT-FILL` |
| region | a region inside the page, under the page heading | `Section` (`title` at the `headingLevel` the outline needs, optional `eyebrow?: string`, `sectionRole="content" \| "callout" \| "brand"`, and `id` for in-page anchors) | judgement |
| card | one subject's own face | the card's label (`card.choose.role`) | `DNA-COMMON-CARD-LABEL-HEADING` |

Choice `page-header.choose.slot`: which slot carries a fact about the page. Each fact has one carrier.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| trail | every page of an app console | `breadcrumbs` (the last item is this page; on a phone the trail stays one line, its middle ancestors folded into "…" and long names cut with an ellipsis), or `breadcrumbs: "root"` on the console's root page, which has no trail by design and draws nothing | lint `starci-grammar/page-breadcrumbs` |
| identity | the page is one subject with an identity mark (a provider, a person, an agent) | `mark`: a decorative `Avatar`, `IconTile` or provider mark | judgement |
| status | an outcome authority settled about the subject (connected, test mode) | `status`: `Badge` or `StatusDot` chips beside the heading (`chip.choose.role`) | `DNA-COMMON-BADGE-BELOW-RAMP` |
| summary | short neutral facts that identify the subject (provider, account, count) | `meta`, one line; labelled facts are `DescriptionList items` (placed in `PageHeader` or `PaneHeader`'s `meta` slot, where `HeaderMetaContext` lays them out inline as `lead · term · description`), and a fact that names a person or an agent (the agent, who answers for it) leads with their `avatar` (24), never a generic glyph | judgement |
| explanation | a sentence saying what the page is for | `description`, one line | judgement |
| command | a command on the whole page | `actions`: `Button`s by look (`button.choose.variant`): ONE `primary` (the main CTA) and every other command `border` (as [core](../../grammars/core/look.md#button), [offset-pop](../../grammars/offset-pop/look.md#button) draw it); the overflow is a `border` `IconButton` menu | candidate: at most one primary (CTA-1) |
| views | the page's main area switches between views | row 1 of `header.tabs`, the tuple `[views]` (`tabs.choose.level:page`; the one-row object `tabs: { label, items, ... }` is the same row), never a `Tabs` first in the body | lint `starci-grammar/page-tabs-in-header`; `DNA-COMMON-PAGE-HEADER-TABS-ON-SEPARATOR` |
| sub-views | a filter inside the view row 1 shows (level 2) | row 2 of the tuple, `header.tabs: [views, { kind: "filter", label, items, selectedKey, onSelect, lead?, end?, chips?, clear?, collapse? }]`: compact filter tabs on the band's toolbar tier, no line of their own, `end` (dropdowns, a search) pushed to the row's end, the active filters as `chips` with `clear` ("Xoá lọc"), and on a phone `collapse` ("Lọc" with its count, a bottom sheet). The active view only supplies row 2's data; the header draws both rows. `header.subTabs` is a deprecated alias of `tabs[1]` | type: a tuple of at most two rows; lint `starci-grammar/tabs-depth` |
| filters | filters that are not tabs (a period, an owner, a search), with or without row 1, and no row 2 | `header.toolbar` (a `ReactNode`, typically a `PageToolbar` with `lead` (a label or the open folder's breadcrumb), `search` (grows into the room left), `filters`, `actions` (the view's border commands, last on the row), `chips`, `clear`, `collapse`; ONE row, never a search, a toggle and the commands on rows of their own): the same toolbar tier and hairline. With no row 1 at all a filter strip is `toolbar: <PageToolbar tabs={...} />` | type: `toolbar` never beside a row 2 |
| level-3 | a third choice under row 2 | a dropdown in row 2's `end`, never a third tab row (a third row is a type error) | type |

## The sticky header and its tiers
Owner 2026-12-02. The band is **fixed, the body scrolls**: the trail, the title, the description, the actions, both tab rows and the toolbar stay
sticky under the app bar on an opaque ground while only the body scrolls under them.

- **Row 1 (`tabs[0]`, what switches the whole page).** The tabs stand flush on ONE line, edge to edge of the region: alone, it is the band's
  bottom border; with a toolbar tier under it, it is the tab row's own full-width edge. The tab text keeps the content edge; nothing stands between
  tabs and line, and no second border stands between the header and the tabs.
- **Row 2 (`tabs[1]`, a filter inside the view row 1 shows) and `toolbar`.** The toolbar tier under row 1's line: underline filter tabs (their hit row
  the one control size, 40, level with the dropdowns; no line of their own) sharing the row with `end` pushed to its end, the active filters as removable chips with "Xoá lọc", and on a phone
  (the tier under 30rem) `end`, the chips and the clear fold behind one `collapse` button ("Lọc") carrying the count, which opens them in a bottom
  sheet (`Drawer placement="bottom"`). The tier is closed by ONE hairline, the band's bottom border. A label before row 2 (`lead`) sits on the SAME
  row, left of the tabs, split by a short vertical divider, never stacked above them; a label that repeats the active view's name is dropped, it
  stays only when it adds information ("Phiên bản 3"). A toolbar that folds to nothing but its "Lọc" button takes no line on a phone: the button stands at the end
  of row 1's line, or without tabs at the end of the title's. So a page's own filters go in `header.toolbar`, never in a `PageToolbar` that opens the body.
- **The divider.** A band with no tab row and no toolbar closes on the same bottom hairline, always drawn (owner 2026-12-11, "page header phải có
  divider"): the title, description and commands are parted from the content by one line that runs to the region's end edge.
- **No level 3.** A third choice is a dropdown in row 2's `end`. Two full-width underline rows are never stacked.

The rhythm, held by `src/common/styles.css` (`.starci-core-page-header*`, `.starci-core-page-toolbar*`):

| Case | Rhythm |
| --- | --- |
| row 1 | top 16, the title and description, 12, the tabs on the line (0), the body 16 under the line |
| row 1 and row 2 (or a toolbar) | top 16, the title and description, 12, the tabs on the line (0), 8, the toolbar tier, 8, the closing hairline, 8, the list |
| toolbar, no row 1 | top 16, the title and description, 12, the toolbar tier, 8, the closing hairline, 8, the list |
| no tabs | top 16, the title and description, 16, the band's closing hairline, 16, the content |

Above the tabs there is only the header's own rhythm, never a section gap or a page-body margin. Tabs written in the page body instead of the header
leave a dead band above them (NIVO `/threads` rendered `data-grammar-page-header-tabs="false"` with its filter tabs in the body); the fix is
`header.toolbar` (or row 2 when the page has views). Tabs of one section stand in that `Section`'s head ([tabs.md](tabs.md)
`tabs.choose.placement:section`); split panes give each pane its own head with the same tuple ([pane-grid.md](pane-grid.md) "Pane head slot").
Stories `Compositions/Page header tiers`, `Compositions/Page sub tabs`.

## Variants
`Page`'s `chrome` is the app's, by `page-header.choose.head`: `standard` (the default), `bleed` for an app surface,
`panes` for a tabbed page whose body is a pane grid, or `document` for a scrolling site page. Nothing else: the band, its inset, its separator and where tabs stand are the grammar's
([contract](../../grammars/contract.md#page)); `Page`'s `measure` is the one measure of the header content and the
body, so their edges agree by construction.

`fill` (`bleed` and `panes` only): `viewport` (the default) fills the window below the band, the answer for a route page; `container` fills the page's parent box, for a page that stands in a
bounded frame (a demo window, a framed preview, a panel inside another page). A container page is 100% of its parent and its fill box takes what the band leaves: it reads no window height,
measures nothing and keeps no `minHeight` floor, so the app writes no height override of its own. Owner: `src/common/styles.css` (`[data-grammar-page-fill="container"]`).

**The band stacks under the app bar** (owner 2026-12-02): the band is its own stacking context (`isolation: isolate`), so nothing inside it (an action's
positioned button, a tooltip trigger, the tabs' indicator) paints over a sticky app bar or shell header when the page scrolls; the band and its actions
pass UNDER the bar whole. A Page's band is sticky at its own level (`z-index` 3, under the bar's `--starci-core-top-bar-z` 40), and the page body is
isolated too, so no content rises over the band. An app sets no `z-index` on the header or its actions. Owner: `src/common/styles.css`
(`.starci-core-page-header`, `.starci-core-page > .starci-core-page-body`).

## Size
No size. Commands keep the ramp (`scale.choose.step`); the tab bar lands on `md`. At phone width the commands wrap
under the heading and its facts; a lone command shares the title's line only when both fit, and never stands between the title and the facts.
Where they stand beside a heading with a description or facts, the mark and the commands start on the title's line, never at the middle of the header
(story `Compositions/Page header tiers` TallHeader).

## States
Loading renders the same page with `isLoading`, which `Page` passes to the header: every slot keeps its box, the trail
and the tab labels stay real (STATE-8); the body's blocks own their own loading.

## Owner split
- **Grammar owns:** the surface band, its top and inline inset, the separator at its bottom edge, the heading rank,
  the slot arrangement and wrapping, tabs on the separator; through `Page`, the body's measure and gutter, the region
  step between the band and the body and between its sections, and the clip that keeps the body inside the gutter.
  Layout frames (`WorkspaceShell`, `Grid`, `PaneGrid`) place regions only and never inset a page.
  A full-bleed multi-pane frame (named areas side by side and stacked, flush, told apart as the family
  does ([core](../../grammars/core/look.md#ground-and-surfaces), [offset-pop](../../grammars/offset-pop/look.md#ground-and-surfaces)), a rail pane becoming a drawer when narrow) is a `PaneGrid`, never a `SurfaceCard` wrapped around the
  panes; with `chrome="panes"` the page measures the grid's fill box itself, attaches the grid under the band's
  separator and leaves no gap, block padding or radius between the tab line and the grid.
- **Knowledge decides:** page header vs section; which slot carries a fact; one commit.
- **App author decides:** the trail, the heading, the mark, the facts, the commands and the tabs.

## One start edge: band and body share the cap (MEASURE-8)
The header band's ground is full width; its content (breadcrumbs, title, tabs) is a `PageContainer` of the page's measure, capped at `--grammar-content-max` (80rem) and
centred exactly as the body below it, so on a screen wider than the measure the title and the body share one start edge, and below it both start at the page inset. The
ground of the well still fills the whole well. The toolbar tier (row 2, or `toolbar`) stands in the band at the same x as row 1. `chrome="panes"` gives the band the full
measure: the pane grid spans the region and each pane caps its own content (MEASURE-9).

## Rules
HIERARCHY-3, FONT-4, CTA-1, CTA-6, STATE-6, STATE-8, BOUNDARY-1. Lint: `starci-grammar/page-tabs-in-header` (R324), `starci-grammar/route-page-is-one-page` (R325),
`starci-grammar/page-breadcrumbs`, `starci-grammar/tabs-depth`.
