# Charts: BarChart, LineChart, AreaChart, DonutChart, Sparkline (`@starci/grammar/core/ext/recharts`)

Contract: [Charts](../../grammar/contract.md#charts). Library: recharts, an optional peer pinned in `contexts/stack/pins.yaml`: an app that draws charts installs it.

## Job
Draw a measure over a category or a date as a chart or a sparkline, in the grammar's tokens. Apps use this extension for EVERY chart and sparkline: never hand-drawn SVG, never `recharts` imported directly (`DNA-COMMON-NO-GRAPH-OR-MOTION-LIBRARY`).

## Choose

Which component: [pick/measure/data-views.view](../pick/measure/data-views.view.yaml) `data-views.choose.view` (rows `trend`, `bars`, `activity`, `line`, `shares`). Which props of the one you picked: the API below.

## API
- `data` (rows), `xKey`, `yKey`: the keys read from each row.
- `tone`: a state tone only when the series is good or bad; a group hue (`group-1` to `group-5`) for a series that is only different. Default `accent`.
- `ariaLabel` (required): the chart is one image named by it. `emptyLabel` (required): the words shown when `data` is empty.
- `xAxisLabel`, `yAxisLabel`, `seriesLabel` (tooltip), `formatX`, `formatY`: words and number or date formatting come from the app, never from the chart.
- `quiet`: the series the reader follows in the foreground and everything else muted, so a chart adds no accent of its own. Use it on every chart of a screen that already has its accent mark (a chosen bar in `highlightTone`, a primary button), and leave the accent for a screen whose one chart is its subject. `SegmentBar` and `FunnelChart` take the same.
- `Sparkline` takes no axes, `tone` or `emptyLabel`: the words beside it carry the direction, and a status colour stands on those words only (`Figure.trend`). A series of zeros only draws nothing: the figure is words ("Same as yesterday").
- `BarChart highlightLast`: a weekly or daily series whose question is the latest period.
- `BarChart highlight`: CHOSEN bars apart (a list of x values, or a test on a row), in `highlightTone`; `highlight` replaces `highlightLast`. `capacity` (`value`, `label`) is a level the bars or an area are read against. `showValues` writes each bar's value above it, so the reading never depends on the grid.
- `AreaChart`: `series` (further `{ key, label, tone? }` of the same rows; an untoned one takes the next group hue: [graph](graph.md#group-colours)) and `stacked`.
- `DonutChart`: `data` of `{ label, value, tone? }`, `centerFigure` (a total or "68%") and `centerCaption`, `otherLabel` (the app's "Khác"), `maxSegments` (2 to 6: the smallest parts past it fold into Other), `formatValue`, `formatShare` (given whole percents that add up to 100).
