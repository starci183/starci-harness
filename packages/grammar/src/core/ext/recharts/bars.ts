import { type ChartRow } from "./shared.js"
import { readX } from "./rows.js"
import { type ChartTone, CHART_QUIET_BAR, CHART_QUIET_INK, CHART_QUIET_SAID, chartToneColor } from "./tokens.js"
import type { BarChartHighlight } from "./BarChart.js"

// The height of a chart and the fill of its bars: plain values, which a server component can read too.

export const DEFAULT_CHART_HEIGHT = 240

/** The fill of each of `count` bars: the tone, and with `highlightLast` the last one in the ink. */
export const barFills = (count: number, tone: ChartTone, highlightLast: boolean): readonly string[] =>
    Array.from({ length: count }, (_unused, index) => (highlightLast && index === count - 1 ? CHART_QUIET_INK : chartToneColor(tone)))

/** Whether bar `index` of `rows` is one of the chosen bars. */
const isChosen = <Row extends ChartRow>(highlight: BarChartHighlight<Row>, row: Row, index: number, xKey: keyof Row & string): boolean =>
    typeof highlight === "function" ? highlight(row, index) : highlight.some((chosen) => chosen === readX(row, xKey) || String(chosen) === String(readX(row, xKey)))

/**
 * The fill of every bar of a chart with chosen bars: the chosen in `highlightTone`, by default the ink; every other bar in the one resting colour, the tone or the grey of the quiet mode.
 * A resting bar is the same whether another one is chosen or none is: a chart never changes its look because the day that needed attention is over.
 */
export const barMarkFills = <Row extends ChartRow>(
    rows: readonly Row[],
    xKey: keyof Row & string,
    options: { readonly tone: ChartTone; readonly highlight?: BarChartHighlight<Row>; readonly highlightTone?: ChartTone; readonly quiet?: boolean; readonly isSaid?: boolean },
): readonly string[] => {
    const { tone, highlight, highlightTone, quiet = false, isSaid = false } = options
    const resting = quiet ? (isSaid ? CHART_QUIET_SAID : CHART_QUIET_BAR) : chartToneColor(tone)
    const chosen = highlightTone === undefined ? CHART_QUIET_INK : chartToneColor(highlightTone)
    return rows.map((row, index) => (highlight !== undefined && isChosen(highlight, row, index, xKey) ? chosen : resting))
}
