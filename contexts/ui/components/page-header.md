# Page header

Contract: [Page](../../grammars/contract.md#page), [Section](../../grammars/contract.md#section). Vendor: [Tabs](../../vendor/heroui.md#tabs),
[small members](../../vendor/heroui.md#small-members) (Breadcrumbs, Separator).

## Job
Name **one page**: where it sits (the trail), what it is (the page heading, its mark, status and summary), what the
reader can do to it (the page's commands) and which of its views shows (the page tabs), on one band above the
content (HIERARCHY-3: header first). A route page is one `Page`: that band full width, then the page body in the
page measure and gutter, the band and the body's sections a region step apart.

## Choose

Choice `page-header.choose.head`: what heads the content. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| auth | a sign-in, sign-up, password or auth callback page, mounted only under the auth route group `(auth)` whose own layout draws the auth frame | no `Page`: the auth frame is the page frame, and the page draws its card into it | lint `starci-grammar/route-page-is-one-page` |
| segment | the routes of one subject switched by page tabs (an instance's setup, settings, logs), each tab its own route | the segment's `layout` draws the one `Page` of every route under it: its owner, its pure half or its one root block draws `Page` with `header` and `header.tabs` as link tabs (items with `href`), the routed page as its body. Nothing sits beside that `Page`: the head goes into `header`, never a hand-drawn head beside it. The page owners under it draw body content only and no `Page` | lint `starci-grammar/route-page-is-one-page` |
| page | the top of a route page | exactly one `Page` with `header` (the page header as data) and the page's `measure`; the page's content is its children. The page owner draws it, its pure half does, or, when client data builds the header a server owner may not, the one connected block the owner renders as its root does, the owner's content passed as that block's `children` and through its own Base to the Page body ([FE-FUNCTION-2](../../code/fe/function.md); one level: a block it relays to does not count). Nothing sits beside the `Page`, no second `Page` sits inside it, and the page owner never draws a page head or container of its own; a workbench is such a page; a layout frame draws no page head except the segment `Page` above. A page owner that draws no UI (it only redirects, calls `notFound()` or returns null) draws no `Page` | lint `starci-grammar/route-page-is-one-page`, `starci-grammar/no-hand-rolled-page-header`; `DNA-COMMON-PAGE-HEADER-FIRST`, `DNA-COMMON-PAGE-HEADER-ONE-H1` |
| panes | a tabbed app page whose body is panes (an instance's setup, a dossier browser, a chat) | `Page chrome="panes"`: the header band (with its `tabs` or without) or the trail alone, then exactly one `PaneGrid` attached to the band's separator, full width and to the viewport bottom, with no card, radius or gap. The header takes the inset 12 at every width, so its title, its first tab and the pane content share one edge. The tab line is the only line between the tabs and the grid; the grid's dividers run its full height. A routed tab renders its own `PaneGrid` inside a `flush` pane of that grid | lint `starci-grammar/pane-grid-page`; `DNA-COMMON-PAGE-PANES-FLUSH` |
| app-surface | a single editor or canvas that fills the viewport below the chrome, edge to edge | `Page chrome="bleed"`: no inline gutter, no block padding, no clip, the body is the viewport height left below the trail or the band (its `minHeight` is the floor on a short window), so the surface in it fills the region. Its `header` is the trail alone (`{ breadcrumbs }`, no heading band) or, when the page has a heading or tabs, the band (`title` given) | `DNA-COMMON-PAGE-BLEED-BODY` |
| no-band | the top of a route page with nothing to head (a landing hero) | `Page` without `header`: the body starts one region step down | `DNA-COMMON-PAGE-BODY-GAP` |
| region | a region inside the page, under the page heading | `Section`, whose `title` is the heading, at the `headingLevel` the outline needs | judgement |
| card | one subject's own face | the card's label (`card.choose.role`) | `DNA-COMMON-CARD-LABEL-HEADING` |

Choice `page-header.choose.slot`: which slot carries a fact about the page. Each fact has one carrier.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| trail | every page of an app console | `breadcrumbs` (the last item is this page), or `breadcrumbs: "root"` on the console's root page, which has no trail by design and draws nothing | lint `starci-grammar/page-breadcrumbs` |
| identity | the page is one subject with an identity mark (a provider, a person, an agent) | `mark`: a decorative `Avatar`, `IconTile` or provider mark | judgement |
| status | an outcome authority settled about the subject (connected, test mode) | `status`: `Badge` or `StatusDot` chips beside the heading (`chip.choose.role`) | `DNA-COMMON-BADGE-BELOW-RAMP` |
| summary | short neutral facts that identify the subject (provider, account, count) | `meta`, one line; labelled facts are `MetaFacts items` (each its lead, its muted label with " ·", its value), and a fact that names a person or an agent (the agent, who answers for it) leads with their `avatar` (24), never a generic glyph | judgement |
| explanation | a sentence saying what the page is for | `description`, one line | judgement |
| command | a command on the whole page | `actions`: `Button`s by look (`button.choose.variant`): ONE `primary` (the red CTA) and every other command `border` (its 1px edge on the white surface ground, never a grey fill: Grammar paints the `border` look's ground `--surface`); the overflow is a `border` `IconButton` menu | candidate: at most one primary (CTA-1) |
| views | the page's main area switches between views | `header.tabs` (`tabs.choose.level:page`), never a `Tabs` first in the body | lint `starci-grammar/page-tabs-in-header`; `DNA-COMMON-PAGE-HEADER-TABS-ON-SEPARATOR` |
| sub-views | one page tab has views of its own | `header.subTabs` (valid only with `tabs`): the second and last underline row inside the band, on its own full-width separator, the first label on the content edge | lint `starci-grammar/tabs-depth`; type: `subTabs` needs `tabs` |

## Variants
`Page`'s `chrome` is the app's, by `page-header.choose.head`: `standard` (the default), `bleed` for an app surface or
`panes` for a tabbed page whose body is a pane grid. Nothing else: the band, its inset, its separator and where tabs stand are the grammar's
([contract](../../grammars/contract.md#page)); `Page`'s `measure` is the one measure of the header content and the
body, so their edges agree by construction.

**The band stacks under the app bar** (owner 2026-12-02): the band is its own stacking context (`isolation: isolate`), so nothing inside it (an action's
positioned button, a tooltip trigger, the tabs' indicator) paints over a sticky app bar or shell header when the page scrolls; the band and its actions
pass UNDER the bar whole. A Page's band is sticky at its own level (`z-index` 3, under the bar's `--starci-core-top-bar-z` 40), and the page body is
isolated too, so no content rises over the band. An app sets no `z-index` on the header or its actions. Owner: `src/common/styles.css`
(`.starci-core-page-header`, `.starci-core-page > .starci-core-page-body`).

## Size
No size. Commands keep the ramp (`scale.choose.step`); the tab bar lands on `md`. At phone width the commands wrap
under the heading.

## States
Loading renders the same page with `isLoading`, which `Page` passes to the header: every slot keeps its box, the trail
and the tab labels stay real (STATE-8); the body's blocks own their own loading.

## Owner split
- **Grammar owns:** the surface band, its top and inline inset, the separator at its bottom edge, the heading rank,
  the slot arrangement and wrapping, tabs on the separator; through `Page`, the body's measure and gutter, the region
  step between the band and the body and between its sections, and the clip that keeps the body inside the gutter.
  Layout frames (`WorkspaceShell`, `Grid`, `PaneGrid`) place regions only and never inset a page.
  A full-bleed multi-pane frame (named areas side by side and stacked, flush, with dividers, all on the one white
  ground, a rail pane becoming a drawer when narrow) is a `PaneGrid`, never a `SurfaceCard` wrapped around the
  panes; with `chrome="panes"` the page measures the grid's fill box itself, attaches the grid under the band's
  separator and leaves no gap, block padding or radius between the tab line and the grid.
- **Knowledge decides:** page header vs section; which slot carries a fact; one commit.
- **App author decides:** the trail, the heading, the mark, the facts, the commands and the tabs.

## One start edge: band and body share the cap (MEASURE-8)
The header band's ground is full width; its content (breadcrumbs, title, tabs) is a `PageContainer` of the page's measure, capped at `--grammar-content-max` (80rem) and
centred exactly as the body below it, so on a screen wider than the measure the title and the body share one start edge, and below it both start at the page inset. The
ground of the well still fills the whole well. The second tab layer (`subTabs`) stands in the band at the same x as layer 1. `chrome="panes"` gives the band the full
measure: the pane grid spans the region and each pane caps its own content (MEASURE-9).

## Rules
HIERARCHY-3, FONT-4, CTA-1, CTA-6, STATE-6, STATE-8, BOUNDARY-1. Lint: `starci-grammar/page-tabs-in-header` (R324), `starci-grammar/route-page-is-one-page` (R325),
`starci-grammar/page-breadcrumbs`, `starci-grammar/tabs-depth`.
