# Data views

Contract: [Data views](../../grammar/contract.md#data-views), [BentoGrid, TierScale and MediaRow](../../grammar/role/bento-grid.yaml). How they are drawn: [core](../../grammar/core/look.md#data-views), [offset-pop](../../grammar/offset-pop/look.md#data-views).

## Job
Draw a set of items as stages, as entries on two axes, or as a few amounts to compare, in the four states of a region.

## Choose

Which component: [pick/measure/data-views.view](../pick/measure/data-views.view.yaml) `data-views.choose.view` for amounts, times and places; [pick/scan/list-table.role](../pick/scan/list-table.role.yaml) `list-table.choose.role` for things in stages (`board`), a mixed overview (`bento`) and a plain list.

Choice `data-views.choose.state`: how a view answers while it is not ready. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| loading | the first read has no data | `isLoading` on the view (or its band), with the columns, headings and labels already known | story `navigation-data-data-views--*` |
| error | the read failed | the `error` slot, with its retry | story `navigation-data-data-views--*` |
| empty | the read finished with nothing | the `empty` slot, one action at most ([empty-state](empty-state.md)) | `DNA-COMMON-EMPTY-ACTIONS` |

## The views

A `tone` on any of them is the app's reading of its own numbers, never the chart's verdict.

- **Board.** How a stage answers a drop: [list-table](list-table.md#board). Its `filter` holds the stage strip of a phone.
- **Bento.** `BentoCell` round a `SurfaceCard`; `isFeatured` marks the one that leads.
- **Schedule.** `ScheduleGrid`: an entry from a list beside the grid is dragged in with `startScheduleDrag` from the `DragItem` and arrives at `onDrop` with source `outside`; its keyboard path is to pick it in the list and press a cell (`onCellPress`).
- **Schedule with length.** An `endColumn` makes an entry a bar. Say the share of `progress` in `meta` too. `form="milestone"` is one point, `after` the entries it waits on, `todayAt` on a column the line for now. A row with `isGroup` folds the rows whose
  `parent` it is; the app keeps the state (`isCollapsed`, `onRowToggle`). `onResize` lets the reader move an end. Story `Navigation & Data/Schedule timeline`.
- **Key figures.** `Section kind="figures"`. A figure's `delta` is signed words ("+12%") with a stated tone; `trend` says the direction, and its words (`trendLabel`) carry it; `trendChart` is a `Sparkline` ([charts](charts.md)), none when there is no data or the series is flat at
  zero; `action` commands the thing where it is read (the pause of a workflow's "Trạng thái" cell), never with `href`.
- **Bars and trends** are the charts extension's ([charts](charts.md)).
- **Segments.** `SegmentBar` puts every row on ONE scale; `quiet` when one series is the subject and the others only its context.
- **Proportion.** `ProportionBar`: parts of a known whole (storage against a quota) take `total`, and what is left is named by `rest`, never a `neutral` part.
- **Ranges.** `IntervalChart`: one row is the `isReference`, and its label says so in words.
- **Funnel.** `FunnelChart`: stages in order, never sorted. A count that leaves the funnel sideways (lost, cancelled) is not a stage: it is the `lost` bucket, the app's split in `note`. `stepLabel` writes a step's words; `layout="steps"` is the funnel in one row.
- **Tier scale.** `TierScale`: `kind="levels"` for ranked levels, `"ladder"` for rungs that add up; `state` marks where the reader stands.
- **Legend.** `Legend` explains tones and takes no press; a filter is `Tabs kind="filter"`.
- **Map.** `GeoMap`: the app serves the tiles (`tiles.url`, a PMTiles archive as tile images) and owes their `attribution`; no vendor is called. A single point is a button when `onSelect` is given. A graph of nodes is `diagram.choose.renderer` ([pick/measure/diagram.renderer](../pick/measure/diagram.renderer.yaml)).

`Meter labelTone="muted"` is for a secondary gauge (a usage line at the foot of a rail); a headline gauge keeps the default.

**A status inside a view** (a legend entry, a graph edge label, a cell, a card's state) is an [inline status](identity-mark.md#status-marks); the state of the work in a list or a table is the one chip of its row ([chip](chip.md) `chip.choose.repeat`).

## Board handles

A product demo, a reel or a test that must find a Board card or draw one again never writes a Grammar class: `boardCardOf(root, id)` is the one lookup. A card drawn outside its column (a lifted card in flight, a card carried by the app's own motion) is
`BoardCardGhost row={row}`, or `boardCardGhostHtml(card)` from the card node. The app places, scales and moves the box around it; the ghost takes the width of that box. While it flies, the source card is the Board's `carriedId`.

## A board of one column

An app that shows one stage at a time on a phone puts the stage strip (`Tabs kind="filter"`) in the Board's own `filter`: the lone column then draws no head of its own while the selected tab already says its title. A strip outside `filter`, or a
tab with other words, leaves the head standing (story `surfaces-board-of-one-column--named-by-the-filter`).

## Rules
COLLECTION-1, COLLECTION-4, ACCENT-4, STATE-8.
