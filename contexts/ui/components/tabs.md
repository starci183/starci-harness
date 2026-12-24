# Tabs

Contract: [Tabs](../../grammar/contract.md#tabs). Vendor: [Tabs](../../grammar/heroui.md#tabs). How each strip is drawn: [core](../../grammar/core/look.md#tabs-and-navigation), [offset-pop](../../grammar/offset-pop/look.md#tabs-and-navigation).

## Job
Switch which **panel of content** is shown. Each tab owns a panel; one controlled value selects it (STATE-6).

## Choose

Which component: [pick/go/tabs.role](../pick/go/tabs.role.yaml) `tabs.choose.role`. The choices below are inside `Tabs`.

- **Views** (`panels`): anything that navigates (changes the route or URL) or switches a block's views ("Board / Calendar / List / Figures") is the default `appearance`. Never a row of chips.
- **The switch** (`switch`, "7 days / 30 days", "Auto | Ask") stands loose in no page body, pane or drawer. Lint `starci-grammar/tabs-switch-zone`; `starci-fe/no-primary-tabs-misuse` (R380).
- **The filter strip** (`filter`): the number goes in the tab's `count`, never into the label as "· N", and `isAttention` ONLY on a tab of work waiting for the owner (to handle, to approve, an error). A filter tab keeps a neutral 0; a page tab hides the count at 0. A
  filter strip never folds into a "+n" menu, which hides groups at 390.
- **Presets**: `kind="filter" shape="pill"` is for a short row of saved views ("All", "Mine", "Overdue") where choosing reads as picking a view; tabs of statuses in a table's filter row keep the default. Story `Navigation & Data/Filter pills (0.46.2)`.

Choice `tabs.choose.placement`: where a tab bar stands, decided by what the tabs switch. The first row that applies wins. There is no level 3: a third choice is a dropdown in the toolbar.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| pane | the page is split panes (`PaneGrid`) | each pane applies `page` and `toolbar` to itself with the same tuple: `Pane head={{ title, actions?, tabs?: [views] \| [views, filter] }}` ([pane-grid](pane-grid.md)) | judgement |
| page | the tabs switch the whole page (level 1) | row 1 of `Page header.tabs` (`[views]`) | lint `starci-grammar/page-tabs-in-header` |
| toolbar | the tabs filter inside the view row 1 shows (level 2) | row 2 of the tuple, `Page header.tabs: [views, { kind: "filter", ... }]`. On a page with no views, a strip that narrows one list stands in that list's `Section`, as its `filter` or as a `PageToolbar` right above its table; only one that narrows the whole page is a `PageToolbar` in `header.toolbar` | type (a tuple of at most two rows) |
| section | the tabs switch only one section of a multi-section page | that `Section`'s `filter` row holding the strip alone; a period or mode toggle there is the head's `action` | judgement |
| filter | the tabs narrow one list inside a list pane | inside the list pane, under its search field and above its rows: `Tabs kind="filter"` | judgement |

Choice `tabs.choose.level`: page tabs or region tabs. A set nested inside another set's panel is region tabs; two sets of the same level never nest.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| region | the tabs switch a panel inside a drawer, dialog, card or rail, or the views of one page tab; never reflected in the URL | region tabs, placed inside that surface; for a filter of one page tab, row 2 of `Page header.tabs`, or a set in the page tab's panel | lint `starci-grammar/tabs-depth` (`TABS-DEPTH`: a page stacks at most two layers) |
| page | the tabs switch the page's main area under the page header and may reflect the URL; one set per page | page tabs, `header.tabs` of the `Page` | lint `starci-grammar/page-tabs-in-header`; candidate: at most one page set per page |

## Variants
The role is the choice: `Tabs` takes no size and no width, on a phone or on a wide screen. An app with no sidebar gives the bar `measure="page"`, so the mark, the tabs and the page title start on one edge.

## Use
- **Tabs that reflect the URL** are link tabs: every item carries its `href`, and a server page passes them as data with no `selectedKey` or `onSelect`. Other tabs are controlled by both.
- **Region tabs name their panels** with `panelId`, one id for a single swapped panel or a function from the tab key to its panel's id.
- **An operation that locks panel switching** disables every item (`isDisabled`) and keeps the controlled selection and its panel.
- **While it loads** the tab labels stay real (STATE-8).
- **A strip that plays itself** (a reel of demos, a story, a carousel of cases): `advance`, or a `progress` per tab when a player owns the clock; the app then stops advancing under reduced motion, and the player carries its state for assistive technology.
  Stories `Navigation/Tabs advance`.

## Rules
STATE-6, CTA-1, ACCENT-3, HIERARCHY-3. Lint: `starci-grammar/tabs-switch-zone`, `starci-grammar/tabs-depth`, `starci-grammar/tabs-in-well`, `starci-fe/no-primary-tabs-misuse`, `starci-grammar/page-tabs-in-header`. Proof: FOCUS-2 (arrow
traversal), COLOR-3, UX-7 (tab survives reload).
