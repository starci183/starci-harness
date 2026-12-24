# Page header

Contract: [Page](../../grammar/contract.md#page), [Section](../../grammar/contract.md#section), [Hero](../../grammar/contract.md#hero). Vendor: [Tabs](../../grammar/heroui.md#tabs), [small members](../../grammar/heroui.md#small-members) (Breadcrumbs, Separator).

## Job
Name **one page**: where it sits (the trail), what it is (the page heading, its mark, status and summary), what the reader can do to it (the page's commands) and which of its views shows (the page tabs), above the content (HIERARCHY-3).
A route page is one `Page`.

## Choose

Which component: [pick/read/page-header.head](../pick/read/page-header.head.yaml) `page-header.choose.head`.

What each frame does once it is picked (lint `starci-grammar/route-page-is-one-page` holds the first two):

- **Who draws the `Page`.** The page owner draws it, its pure half does, or, when client data builds the header a server owner may not, the one connected block the owner renders as its root does, the owner's content passed as that block's `children`
  and through its own Base to the Page body ([FE-FUNCTION-2](../../code/fe/function.md); one level: a block it relays to does not count). Nothing sits beside the `Page`, no second `Page` sits inside it, and the page owner never draws a page head or
  container of its own; a workbench is such a page. A layout frame draws no page head except the segment `Page` below. A page owner that draws no UI (it only redirects, calls `notFound()` or returns null) draws no `Page`.
- **A segment.** The segment's `layout` draws the one `Page` of every route under it: its owner, its pure half or its one root block draws `Page` with `header` and `header.tabs` as link tabs (items with `href`), the routed page as its body.
- **An auth page** is mounted only under the auth route group `(auth)`, whose own layout draws the auth frame.
- **`chrome="panes"`** (lint `starci-grammar/pane-grid-page`): the band or the trail alone, then exactly one `PaneGrid`. A routed tab renders its own `PaneGrid` inside a `flush` pane of that grid.
- **`chrome="bleed"`**: the surface in it fills the region. Its `header` is the trail alone (`{ breadcrumbs }`) or the band (`title` given).
- **`chrome="document"`**: each part brings its own measure; with no `header` the page draws no box, and only a plain wrapper with no role, landmark tag or aria name may stand between it and the parts. Checked by `packages/grammar/scripts/check-page-document.mts`.
- **`fill="container"`** (`bleed` and `panes`): the page stands in a bounded frame (a demo window, a framed preview, a panel inside another page) and reads no window height, so the app writes no height override of its own.

Choice `page-header.choose.slot`: which slot carries a fact about the page. Each fact has one carrier.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| trail | every page of an app console | `breadcrumbs`, the whole trail (the last item is this page; the band folds it on a phone), or `breadcrumbs: "root"` on the console's root page, which has no trail by design | lint `starci-grammar/page-breadcrumbs` |
| identity | the page is one subject with an identity mark (a provider, a person, an agent) | `mark`: a decorative `Avatar`, `IconTile` or provider mark | judgement |
| status | the state authority settled about the subject of the page (test mode, disconnected) | `status`: one chip at most beside the heading ([pick/state/chip.repeat](../pick/state/chip.repeat.yaml) `chip.choose.repeat`); what is normal takes none | judgement |
| summary | short neutral facts that identify the subject (provider, account, count) | `meta`, one line; labelled facts are `DescriptionList items`, and a fact that names a person or an agent (the agent, who answers for it) leads with their `avatar`, never a generic glyph | judgement |
| explanation | a sentence saying what the page is for | `description`, one line | judgement |
| command | a command on the whole page | `actions`: `Button`s by look (`button.choose.variant`): ONE `primary` and every other command `border`; the overflow is a `border` `IconButton` menu | candidate: at most one primary (CTA-1) |
| views | the page's main area switches between views | row 1 of `header.tabs`, the tuple `[views]` (`tabs.choose.level:page`), never a `Tabs` first in the body | lint `starci-grammar/page-tabs-in-header` |
| sub-views | a filter inside the view row 1 shows (level 2) | row 2 of the tuple, `header.tabs: [views, { kind: "filter", label, items, selectedKey, onSelect, lead?, end?, chips?, clear?, collapse? }]`: dropdowns and a search in `end`, the active filters as `chips` with `clear` ("Xoá lọc"), and on a phone `collapse` ("Lọc" with its count). The active view only supplies row 2's data; the header draws both rows | type: a tuple of at most two rows; lint `starci-grammar/tabs-depth` |
| filters | filters that are not tabs (a period, an owner, a search), with or without row 1, and no row 2 | `header.toolbar`, typically a `PageToolbar` with `lead` (a label or the open folder's breadcrumb), `search`, `filters`, `actions` (the view's border commands), `chips`, `clear`, `collapse`; ONE row, never a search, a toggle and the commands on rows of their own. With no row 1 at all a filter strip is `toolbar: <PageToolbar tabs={...} />` | type: `toolbar` never beside a row 2 |
| level-3 | a third choice under row 2 | a dropdown in row 2's `end`, never a third tab row | type |

## Tabs and filters go in the header
- A page's own filters go in `header.toolbar`, never in a `PageToolbar` that opens the body, and tabs never in the body: they leave a dead band above them. Tabs of one section stand in that `Section`'s head ([tabs](tabs.md)
  `tabs.choose.placement:section`); split panes give each pane its own head with the same tuple ([pane-grid](pane-grid.md)).
- `lead` stands before row 2 only when it adds information ("Phiên bản 3"); a label that repeats the active view's name is dropped.
- The band sticks and passes under the app bar by itself: an app sets no `z-index` on the header or its actions.
- `Page`'s `measure` is the one measure of the header content and the body.
- While it loads, `isLoading` goes to the `Page`; the body's blocks own their own loading (STATE-8).

Stories `Compositions/Page header tiers`, `Compositions/Page sub tabs`.

## Rules
HIERARCHY-3, FONT-4, CTA-1, CTA-6, STATE-6, STATE-8, BOUNDARY-1, MEASURE-8. Lint: `starci-grammar/page-tabs-in-header` (R324), `starci-grammar/route-page-is-one-page` (R325),
`starci-grammar/page-breadcrumbs`, `starci-grammar/tabs-depth`.
