import { type ChartRow } from "./shared.js"
import { readX } from "./rows.js"
import { type ChartTone, CHART_QUIET_INK, chartToneColor, CHART_QUIET_MUTED, chartToneSoftColor } from "./tokens.js"
import type { BarChartHighlight } from "./BarChart.js"

// The height of a chart and the fill of its bars: plain values, which a server component can read too.

export const DEFAULT_CHART_HEIGHT = 240

/** The fill of each of `count` bars: every bar in the tone, or with `highlightLast` the last in the tone and the others in its soft pair. */
export const barFills = (count: number, tone: ChartTone, highlightLast: boolean): readonly string[] =>
    Array.from({ length: count }, (_unused, index) => (!highlightLast || index === count - 1 ? chartToneColor(tone) : chartToneSoftColor(tone)))

/** Whether bar `index` of `rows` is one of the chosen bars. */
const isChosen = <Row extends ChartRow>(highlight: BarChartHighlight<Row>, row: Row, index: number, xKey: keyof Row & string): boolean =>
    typeof highlight === "function" ? highlight(row, index) : highlight.some((chosen) => chosen === readX(row, xKey) || String(chosen) === String(readX(row, xKey)))

/**
 * The fill of every bar of a chart with chosen bars: the chosen in `chosenTone` (or in the ink of the quiet mode), the rest in the muted step (the quiet mode's, or the tone's soft pair);
 * with none chosen, every bar in the tone (the quiet mode: the ink).
 */
export const barMarkFills = <Row extends ChartRow>(
    rows: readonly Row[],
    xKey: keyof Row & string,
    options: { readonly tone: ChartTone; readonly highlight?: BarChartHighlight<Row>; readonly highlightTone?: ChartTone; readonly quiet?: boolean },
): readonly string[] => {
    const { tone, highlight, highlightTone, quiet = false } = options
    const base = quiet ? CHART_QUIET_INK : chartToneColor(tone)
    const chosenFill = highlightTone === undefined ? base : chartToneColor(highlightTone)
    const resting = quiet ? CHART_QUIET_MUTED : chartToneSoftColor(tone)
    const chosen = highlight === undefined ? undefined : rows.map((row, index) => isChosen(highlight, row, index, xKey))
    if (chosen === undefined || !chosen.some(Boolean)) return rows.map(() => base)
    return chosen.map((is) => (is ? chosenFill : resting))
}
