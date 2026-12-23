# Tabs

Contract: [Tabs](../../grammars/contract.md#tabs). Vendor: [Tabs](../../vendor/heroui.md#tabs).

## Job
Switch which **panel of content** is shown. Each tab owns a panel; one controlled value selects it (STATE-6).

## Choose

Choice `tabs.choose.role`: what the peer choice changes. Four roles switch or choose among peers.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| panels | the choice swaps whole panels of content | `Tabs`, then `tabs.choose.level` | `DNA-COMMON-TABS-OWN-PANEL` |
| value | the choice sets one value of a form or toolbar (audience, density, environment, a tool); nothing is swapped out. A tablist is not a form field | a dropdown `Select` (`select.choose.role:select`); `RadioGroup` only when each option needs a sentence | judgement |
| switch | the choice toggles a period or mode of the same data in one block without navigating ("7 days / 30 days", "Day / Week / Month"): two to four short, fixed options, no count, no destination | `Tabs appearance="primary"` (HeroUI's primary variant): the `action` of the `Section` that holds the data it switches, at the end of its head row, or, for the mode choice of one row ("Auto | Ask" on an ability row), the value of that row's `control`; never loose in a page body, a pane or a drawer, never joined buttons | lint `starci-grammar/tabs-switch-zone` (a `<Tabs appearance="primary">` in JSX outside a `Section action` or a row `control`), `starci-fe/no-primary-tabs-misuse` (R380: items beyond two to four, a `count`, an `href` or `isAttention`) |
| filter | the choice narrows a collection that stays in place | `Tabs kind="filter"`: drawn as the page tabs ([core](../../grammars/core/look.md#tabs-and-navigation), [offset-pop](../../grammars/offset-pop/look.md#tabs-and-navigation)), except in the toolbar tier (`tabs.choose.placement:toolbar`), where level 2 is compact: 32 high, 8 between labels, no line of its own (owner 2026-12-02); each with its `count` drawn as a 12px chip (neutral always, selected or not; the accent soft pair ONLY on a tab marked `isAttention`, work waiting for the owner: to handle, to approve, an error; a filter tab keeps a neutral 0, a page tab at layers 1 and 2 hides the chip at 0; a count is never written into the label as "· N"); a strip wider than its row scrolls sideways inside its own scroller with fading edges, every tab kept, the selected one scrolled into view (it never folds into a "+n" menu, which hides groups at 390) | `DNA-COMMON-TABS-FILTER-COMPACT`, `DNA-COMMON-TABS-FILTER-NO-FOLD`; `check:type` |
| nav-item | the choice picks one item of a navigation-like list | `ListBox` selecting by fill with no check (`list-table.choose.role:pick`) |

**The look rule** (owner 2026-12-02): `appearance="secondary"` (called the underline below) is for views and for filters with counts; `appearance="primary"` (the pill) is ONLY a period or mode toggle of two to four options with no count and no navigation.

**The names say the role, the family draws it** (owner 2026-12-23): between the pages of an app, the second layer of `TopBar` (`subnavigation`) is one strip on one line across the whole bar; inside a page (`Page header.tabs`, a region, a filter) "underline" names the strip whatever a family draws, a line or a track ([core](../../grammars/core/look.md#tabs-and-navigation), [offset-pop](../../grammars/offset-pop/look.md#tabs-and-navigation)). An app with no sidebar gives the bar `measure="page"`, so the mark, the tabs and the page title start on one edge.

**Views are secondary**: anything that navigates (changes the route or URL) or switches a block's views ("Board / Calendar / List / Figures") is the underline, `appearance="secondary"` (the default) with `kind="views"`, and a list's status filter ("In progress / Done") is the same underline with `kind="filter"`, its count in the tab's `count` slot; the pill (`appearance="primary"`) is ONLY the period or mode toggle of the same data that does not navigate. Neither is ever drawn as a row of chips, and a value of a form or toolbar is a [select](select.md), never a tablist. A primary item never takes `href` (the type refuses it, and a development throw catches what the type cannot see).

Choice `tabs.choose.placement`: where a tab bar stands, decided by what the tabs switch (owner 2026-12-02). The first row that applies wins. Two full-width
underline rows are never stacked, and there is no level 3: a third choice is a dropdown in the toolbar.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| pane | the page is split panes (`PaneGrid`) | each pane applies `page` and `toolbar` to itself with the same tuple: `Pane head={{ title, actions?, tabs?: [views] \| [views, filter] }}`, its own fixed head (pane top 12, the title, 8, row 1 flush to the pane edges and the divider on its line, then row 2 on the pane's toolbar tier and one closing hairline, 8, the content); each pane body scrolls on its own. A row 2 that narrows one pane lives in that pane's head; a filter that narrows every pane (a 7 / 30 day period) is the page header's row 2 or `toolbar` | judgement |
| page | the tabs switch the whole page (level 1) | row 1 of `Page header.tabs` (`[views]`; the one-row object is the same row): flush on the band's ONE line, edge to edge of the region, the tab text on the content edge, no gap between tabs and line, no second border between header and tabs; fixed with the band | lint `starci-grammar/page-tabs-in-header`; `DNA-COMMON-PAGE-HEADER-TABS-ON-SEPARATOR` |
| toolbar | the tabs filter inside the view row 1 shows (level 2) | row 2 of the tuple, `Page header.tabs: [views, { kind: "filter", ... }]`: compact underline filter tabs, no full-width line of their own, sharing the row with `end` (dropdowns, a search) pushed to its end, closed by one hairline; a label that adds information (`lead`, "Phiên bản 3") stands left of them on the same row behind a short vertical divider; fixed with the header. A filter strip on a page with no views is a `PageToolbar` in `header.toolbar` | type (a tuple of at most two rows) |
| section | the tabs switch only one section of a multi-section page | that `Section`'s `filter` row holding the strip alone: 8 under the section title, the line section-wide, 12 to the content, scrolling with the page; a period or mode toggle there is the pill, the head's `action` at its end | judgement |
| filter | the tabs narrow one list inside a list pane | inside the list pane, under its search field and above its rows: `Tabs kind="filter"` | judgement |

Choice `tabs.choose.level`: page tabs or region tabs. A set nested inside another set's panel is region tabs;
two sets of the same level never nest, and a page stacks at most two underline layers (`TABS-DEPTH`): the page tabs and one
region set.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| region | the tabs switch a panel inside a drawer, dialog, card or rail, or the views of one page tab; never reflected in the URL | region tabs, placed inside that surface; for a filter of one page tab, row 2 of `Page header.tabs` (level 2, compact, on the band's toolbar tier under row 1's line, no full-width line of its own; `header.subTabs` is its deprecated alias), or a set in the page tab's panel, which draws its own separator | `DNA-COMMON-TABS-BY-LAYER`; lint `starci-grammar/tabs-depth` (a third underline layer in one file) |
| page | the tabs switch the page's main area under the page header and may reflect the URL; one set per page | page tabs, `header.tabs` of the `Page` (they stand on its band's separator) | `DNA-COMMON-TABS-BY-LAYER`, `DNA-COMMON-PAGE-HEADER-TABS-ON-SEPARATOR`; lint `starci-grammar/page-tabs-in-header`; candidate: at most one page set per page |

## Variants
The role is the choice (`tabs.choose.role`): the grammar draws page, region and filter (`kind="filter"`) tabs as one
look, standing on the content edge they share with the title above and the box below
([contract](../../grammars/contract.md#tabs), [presentation](../presentation.md#space) Text edge), and a mode or
period switch as the pill of `appearance="primary"`. `Tabs` takes no `variant` to pass.

## Tabs with progress
An auto-advancing strip (a reel of demos, a story, a carousel of cases: each view plays and hands over to the next) gives every tab its `progress`,
a share from 0 to 1 of how far that view has run (0.64.65). Each tab then draws a 2px empty track where the selected underline would lie, filled
from the reading start in the underline colour by the share; the fill is the selection's mark, so the strip's own travelling underline is not drawn.
The app owns the clock (its player's time, a timer) and passes the share as it changes; the Grammar clamps it, eases the fill between two values
and steps it under reduced motion, where the app also stops advancing on its own. The line is decoration (`aria-hidden`): the player carries its
state for assistive technology. Underline tabs only (`appearance="primary"` refuses it); it works in a strip that scrolls, the playing tab kept
in view. Stories `Mobile standard 2 (0.64.65)/Tabs: *`.

## Filter presets as pills
`Tabs kind="filter" shape="pill"` draws a filter strip as pills on a track. The decision: there is ONE pill look in the grammar, HeroUI's primary variant (the track and the pill) that `appearance="primary"` already draws, so the filter pill reuses that drawing and adds none; `shape` only picks which of the two looks a filter strip wears. The underline stays the default and the answer for tabs of statuses that stay in a table's `Section` filter row; the pill is for a short row of PRESETS (saved views: "All", "Mine", "Overdue") where choosing reads as picking a view. What a filter strip has stays (a `count` chip per tab, `isAttention`, the sideways scroll with the selected tab always visible, never a "+n" fold); what the pill has stays (no line under it). `appearance="primary"` is still the mode or period switch of two to four options with no count and no destination (R380); `shape="pill"` needs `kind="filter"` (a development error otherwise). Story `Navigation & Data/Filter pills (0.46.2)`.

## Size
No size prop: the bar lands on `md` ([../scale.md](../scale.md)). Every tab is 14 with a 40 high target (the control step) and one
selected weight, 500, plus the underline, whatever the layer: page tabs, region tabs, filter tabs and the pill alike; the one smaller step is level 2 in the
toolbar tier (32 high, the same text), told by its position under the level-1 line (FONT-7 in
[../presentation.md](../presentation.md#type); measure `check:type`, `packages/grammar/scripts/check-type-roles.mts`). A set is never drawn one size smaller than the set above it; the layer is
told by position and by the separator, not by type size, so a second row never reads as a footnote of the first. The pane line rule: region tabs inside a pane (a `Tabs` strip that ends a `PaneSection`) sit on ONE full-width separator, the
band's bottom edge through the pane inset; the strip draws no short line of its own, no padding stands under it, and the
neighbouring pane loses its block-start border, so there is no second border 12px lower. A tab
without a leading glyph always shows its label, at every width. Overflowing tabs scroll with edge carets (OVERFLOW-4), and the
selected tab opens fully in view on the first render and on every change of the selection, the list or the box: clear of the carets'
gutter and of the strip's fading edge on a side where more tabs wait, centred when it is wider than that room.

A command that belongs at the end of a strip (an "Add region" button) is the strip's `end` slot, inside the strip frame
after the tabs and centred in its height, so the strip's line (its own, or the page band's) spans the full column under it;
a `Cluster` placed beside the strip for this is refused by review, because it cuts the line.

## States
Selected is a persistent value with a non-colour cue (indicator geometry); hover and focus never carry it
(ACCENT-3). Loading keeps the tab labels as real text (STATE-8).
An unavailable tab carries `isDisabled` on its item; HeroUI keeps it out of selection and keyboard traversal and
blocks its link navigation. When an operation locks panel switching, disable every item while retaining the
controlled selection and its panel.

## Owner split
- **Grammar owns:** both looks, the nesting-based default, indicator motion, page inset, overflow carets, for
  link tabs the selected tab from the current path, and for page tabs the page body as the one panel every tab controls
  (`Page` names it by the tab list). Region tabs name their panels with `panelId`, one id for a single swapped panel or
  a function from the tab key to its panel's id.
- **Knowledge decides:** tabs vs select vs tags vs list; page vs region placement; one page set per page.
- **App author decides:** the items, their labels and panels, whether page tabs reflect the URL. Tabs that reflect
  the URL are link tabs: every item carries its `href`, and a server page passes them as data with no
  `selectedKey` or `onSelect`; other tabs are controlled by `selectedKey` and `onSelect`.

## The second layer
Spacing under a tab line (`--grammar-tab-line-gap`, 16): under a `Page` header that carries row 1 alone, the body starts 16 below the band's bottom
border (the line the page tabs stand on), not a region step. Owner: `packages/grammar/src/common/styles.css` (the page body rule beside `--grammar-tab-line-gap`).

The second layer is row 2 of the tuple, drawn on the toolbar tier (owner 2026-12-02): inside the sticky band, 8 under row 1's line, its compact filter
tabs (32 high, no full-width line of their own, the first label on the content edge, the same x as row 1) on one row with `end` pushed to the end, 8
above the band's closing hairline; the list follows 8 below that line. `header.subTabs` is a deprecated alias of `tabs[1]`. A level-2 strip never stands loose in the
page body or in a pane body: lint `starci-grammar/tabs-in-well` refuses an underline `Tabs` written in the body of a
`Page`, `Pane` or `PaneSection` outside a header row of its own or, `kind="filter"`, a `Section`'s `filter` row ([list-table.md](list-table.md) "Filter row").

A strip wider than its box scrolls to bring the selected tab into view and stops at the start of a tab: what is left of the one before is never a bare count. With the first tab selected it stands at the very start. A strip the reader scrolled stays where they put it until the selection or the window changes. A page control stands only when the tabs are wider than the room the strip has without the control's gutter.

## Rules
STATE-6, CTA-1, ACCENT-3, HIERARCHY-3. Lint: `starci-grammar/tabs-switch-zone`, `starci-grammar/tabs-depth`, `starci-grammar/tabs-in-well`,
`starci-fe/no-primary-tabs-misuse`, `starci-grammar/page-tabs-in-header`. Proof: FOCUS-2 (arrow traversal), COLOR-3, UX-7 (tab survives reload).
