# Data views

Contract: [data-views](../../grammars/contract.md#data-views).

## Meter reading voice
`Meter labelTone="muted"` is the quiet reading of a secondary gauge (a usage line at the foot of a rail, under a footer): the label and the value muted, 12 regular; the default stays the foreground label at 14 medium. It colours words only (`tone` colours the fill). Not made the default: a headline gauge keeps its
label. Evidence (Rule 1): NIVO console shell canvas, repository `nivoos-lite` at `8759c8ab`, `.starcistacks/canvas/pages/01-shell-app.html``:208` ("Credit tháng này 7.200 / 10.000": a muted 12 label and value over a 4px bar). Story `Navigation/Shell gaps (0.46.0)` `QuietMeter`.

## Bars follow HeroUI ProgressBar sizes
Every bar-like data mark (`Meter` and its segments, `Progress` and its steps, `ProportionBar`, a `FunnelChart` stage, the ext
`DonutChart` ring) is HeroUI v3 ProgressBar's own track: sm 4px, md 8px (the default), lg 12px, at the vendor's corner for that
size (a quarter, a half, three quarters of `--radius`), never a full pill and never a height of the grammar's own; a donut's ring is
the md track thick, its diameter a chart size (64, 120, 160). The steps are the `--grammar-bar-*` tokens (owner: `@starci/grammar`
`src/common/ramps.css` "BARS"; drawn by the bar stories). Why: a bar is read against the vendor's own progress bars on the
same screen, and a grammar-invented height reads as a second component. The empty track keeps the measures' one neutral
(`--starci-core-track`, [toast-alert](toast-alert.md)).

## Job
Draw a set of items as stages, as entries on two axes, or as a few amounts to compare, in the four states of a region.

## Board handles

A product demo, a reel or a test that must find a Board card or draw one again never writes a Grammar class (0.64.80). Each column carries `data-grammar-board-column` (its id) and each card `data-grammar-row-id` (its row id), and
`boardCardOf(root, id)` is the one lookup: the card's `<li>`, or `null`. A card drawn outside its column (a lifted card in flight, a ghost, a card carried to its new column by the app's own motion) is `BoardCardGhost row={row}`
(from the row data) or `boardCardGhostHtml(card)` (markup of the card node, drawn inside its own card list): the card face, a soft lifted shadow, `aria-hidden`, `inert`, and its commands drawn as a picture
([list-table](list-table.md) "Inert actions"). The app places, scales and moves the box around it; the ghost takes the width of that box.

## A board of one column

An app that shows one stage at a time on a phone puts the stage strip (`Tabs kind="filter"`) in the Board's own `filter`. The lone column fills the width. While the strip's
selected tab already says the column's title, and its count when it has one, the column draws no head and its title is its accessible name; a lone column nothing
above names keeps its head. No prop asks for it: a strip outside `filter`, or a tab with other words, leaves the head standing (story `surfaces-board-of-one-column--named-by-the-filter`).

## Choose

Which component: [pick/measure/data-views.view](../pick/measure/data-views.view.yaml) `data-views.choose.view` for amounts, times and places; [pick/scan/list-table.role](../pick/scan/list-table.role.yaml) `list-table.choose.role` for things in stages (`board`), a mixed overview (`bento`) and a plain list.

Choice `data-views.choose.state`: how a view answers while it is not ready. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| loading | the first read has no data | `isLoading` on the view (or its band): the columns, headings and labels given stay real and the entries draw as geometry | story `navigation-data-data-views--*` |
| error | the read failed | the `error` slot: the view's place shows the failure with its retry | story `navigation-data-data-views--*` |
| empty | the read finished with nothing | the `empty` slot, one action at most ([empty-state](empty-state.md)) | `DNA-COMMON-EMPTY-ACTIONS` |

## The views

`ScheduleGrid`, `IntervalChart`, `FunnelChart`, `SegmentBar`, `ProportionBar` and `GeoMap` require an `empty` answer.

- **Board.** `Board`: one column per stage with its count, each column one lane (the neutral recessed ground, the card radius, no edge, no shadow; presentation.md "The board column lane") and each item an object card standing on it (a recessed ground is not a card, so `DNA-COMMON-NO-RAISED-SURFACE-IN-SURFACE` holds); an empty stage says so in place; a card is dragged by mouse, touch (a long press; held at an edge it scrolls the stages), keyboard or screen reader through react-aria (grip on hover and focus, always on touch; origin slot, lifted card, drop slot with the stage's `dropHint`, an `endBand` after the last stage) and a stage answers a drop `boardAllow`, `boardRefuse(reason)` or `boardNeedsData(kind)` (list-table.md "Board").
- **Bento.** `BentoGrid` (`label`, `children`) composing `BentoCell` (`span`, `isFeatured`, `children`) wrapping `SurfaceCard` (featured presentation flows through `BentoContext`, no `emphasis` prop); a tile's `CheckList` of more than three rows slides and its `Meter` rises by themselves. The tiles' inset is 16 and their gap 16. Held by type: fact-only `span` and `isFeatured`; DNA `DNA-COMMON-BENTO-CHECKLIST-TRACK`, `DNA-COMMON-BENTO-MOTION-REDUCED-STATIC`.
- **Schedule.** `ScheduleGrid`: columns and rows named, items placed by both; a phone reads it as an agenda; an entry from a list beside the grid is dragged in with `startScheduleDrag` from the `DragItem` and arrives at `onDrop` with source `outside`, and the keyboard path is to pick it in the list and press a cell (`onCellPress`). A cell's inset is 4 and its entries stack at 4.
- **Schedule with length.** `ScheduleGrid` with `endColumn` on the entry: one bar over the columns it crosses in its row (overlapping bars of one row take their own lines), `progress` 0 to 1 fills it from its start (say the share in `meta`), `form="milestone"` draws a diamond in one column, `after` lists the entries it waits on and an arrow runs from the end of each, a column's `todayAt` draws the line for now in place of the tint, a row with `isGroup` folds the rows whose `parent` is it (`isCollapsed`, `onRowToggle`; the app keeps the state), and `resize` puts handles on both ends that move an end by drag or by the arrow keys of the focused handle (`onResize`); under 48rem the table is the agenda and each bar names the columns it covers. Story `Navigation & Data/Schedule timeline`.
- **Key figures.** `Section kind="figures"`, the flat figures (no tile, no ground, no outer border, thin hairlines between them; [composition](../composition.md) COLLECTION-4); a figure may carry `delta` (`{ text, tone }`: signed words such as "+12%" in a soft `success`, `danger` or `neutral` chip right after the value), `trend` (`up`, `down`, `flat`, with `trendSense`, `trendLabel`) and `trendChart` (the ext `Sparkline`, passed drawn: a neutral line, none for no data or a flat-zero series; the meta words carry the direction in the status colour); the value is the display size 20, its label and meta 14; a figure that signals takes `tone` (`success`, `warning`, `danger`: one small dot in the tone's colour before its label; the value stays `--foreground`), and a figure that is commanded where it is read takes `action` (`{ label, source, onPress, isPending }`, the round 32 `IconButton` at the end of its value line, never with `href`): the pause or resume of a workflow's "Trạng thái" cell.
- **Trend.** `Sparkline` of the charts extension ([charts](charts.md)); under a figure it is `Figure.trendChart` (the app passes the ext `Sparkline`).
- **Bars.** `BarChart` of the charts extension ([charts](charts.md)); core draws no chart.
- **Segments.** `SegmentBar`: a row per whole on ONE scale (the longest row is the full track), the track split into the series' segments, the row's own reading at its end, one legend of the series under the rows; `quiet` makes the first series the foreground and the rest the muted step.
- **Proportion.** `ProportionBar`: one track split by share, a legend with the dot, the label and the amount as real text; parts of a known whole (storage against a quota) take `total`: they fill their share of it and what is left stays the empty track, named by `rest` (the last legend row), never a `neutral` part; no axis, no percentage; the track is HeroUI ProgressBar's (`size` md 8px by default, sm 4px, lg 12px, the vendor's corner, never a pill).
- **Ranges.** `IntervalChart`: a row per label with its range as a bar in the row's soft tone, the point as a mark in the tone itself, one dashed line through every row at the reference row's point (`isReference`; its label says so in words), the value as real text at the row's end and the two scale ends under the plots; `tone` per row is the app's reading, never the chart's verdict; below 33rem of chart width each row stacks, the label and value over the plot. Rows stand 8 apart.
- **Funnel.** `FunnelChart`: per stage a text row ("label · count", the step into it, the down arrow icon and "60%", the share of the stage before that came through, and `value` at its end) over a HeroUI ProgressBar md track (8px), every track the chart's width and every fill from one edge, measured against the largest stage, in the stage's solid `tone` (the app's reading); the step that lost the largest share is in the danger tone, and `stepLabel` writes a step's words; no stages, or every stage at zero, is `empty`; stages are given in order, never sorted by the chart. A count that leaves the funnel sideways (lost, cancelled) is not a stage: it is the `lost` bucket (label, count, the app's split in `note`), drawn after the last stage and never part of the scale; `layout="steps"` is the compact funnel of ONE row (a column per stage: name, count with the share that came through, a short track), side by side from 36rem of chart width and the rows layout below it; `quiet` takes the fills to the foreground. Stages stand 8 apart.
- **Tier scale.** `TierScale` (`label`, `items` with `id`, `marker`, `title`, `description`, `state`, `kind`). Rungs stand 12 apart, the inset is 16. Held by type: typed `items` (`NoChildren`); fact-only `state` and `kind`.
- **Legend.** `Legend`: a mark in the tone then its label, on one line that wraps when narrow; it explains tones and takes no press (a filter is `Tabs kind="filter"`); `form="milestone"` draws the diamond mark. It stands 8 beside its view. Story `Navigation & Data/Legend`.
- **Map.** `GeoMap`: points with a count on a raster tile ground the app serves (`tiles.url` with `{z}/{x}/{y}`, `attribution` required; no key, no vendor call of the grammar's own; a PMTiles archive is served by the app as tile images), pan and zoom by drag, buttons, keys, pinch or Ctrl/Command with the wheel, crowded points merge into a cluster that zooms in on press, a single point is a button when `onSelect` is given, and a ranked list of every point is the reading for assistive technology; a graph of nodes is `diagram.choose.renderer` ([pick/measure/diagram.renderer](../pick/measure/diagram.renderer.yaml)); `labels`, `attribution` and `empty` are required. Held by story `Navigation & Data/Geo map` (its play functions prove the clusters, the keys and the list).

**Status inside a view (the status-mark rule; [identity-mark](identity-mark.md) "Status marks").** A status word inside a view (a legend entry, a graph edge label, a cell, a board card's state) is the inline status (A), `InlineStatus`: the bare glyph (24px beside 14px words, 20px in a 12px line) and its words in the state's foreground, no plate. In a table or a list the state of the work is the one chip of its row, `Badge state`; what is as normal, a trait or already said by the filter is no chip ([chip](chip.md) `chip.choose.repeat`). A node or a row that leads with a mark takes the round 40px tile (B), the subject icon on the state's plate (a graph node's kind, a workflow), and its status trails as (A); a run's steps read as a `Timeline` with the status glyph. Never two large circles side by side.
