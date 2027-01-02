"use client"

import { Bar, BarChart as RechartsBarChart, Cell, LabelList, ResponsiveContainer } from "recharts"
import { cartesianParts, type ChartAxisProps } from "./Axes.js"
import { ChartFrame, asNumberText, asText, readY, type ChartBaseProps, type ChartRow } from "./shared.js"
import { readX } from "./rows.js"
import { CHART_BAR_MAX, CHART_BAR_RADIUS, chartToneColor, type ChartTone } from "./tokens.js"
import { CAPACITY_LABEL, capacityLine, capacityMargin } from "./capacityLine.js"
import type { NoChildren } from "../../tier.js"
import { barFills, barMarkFills, DEFAULT_CHART_HEIGHT } from "./bars.js"

/** Which bars are set apart: the x values of the chosen bars, or a test run on each row. */
export type BarChartHighlight<Row extends ChartRow> = readonly (string | number)[] | ((row: Row, index: number) => boolean)

/** A line across the chart at a level the bars are read against (a day's capacity, a target), with its label. */
export type BarChartCapacity = {
    /** The level, on the y scale. The scale always reaches it, so a line above every bar is still drawn. */
    readonly value: number
    /** What the line is, in the app's words, e.g. "Capacity 9". It is drawn over the plot, at its end, clear of every bar, and ends the chart's accessible name. */
    readonly label: string
}

export type BarChartProps<Row extends ChartRow> = NoChildren & ChartBaseProps<Row> & ChartAxisProps & {
    /** The series colour, one of Grammar's tones. Default `accent`. */
    readonly tone?: ChartTone
    /** The chart's height in px. Default 240; the width is the container's. */
    readonly height?: number
    /**
     * Sets the latest period apart: the last bar in the ink, the others in the tone as ever, and the chart's accessible name ends with the
     * latest value ("Orders per week, 2026-11-16: 120", through `formatX` and `formatY`). Default false.
     */
    readonly highlightLast?: boolean
    /**
     * Sets the CHOSEN bars apart (the days that need attention): they take `highlightTone`, by default the ink. A list of x values or a test on a row. The other bars keep
     * the chart's one look, whether some are chosen or none is. It replaces `highlightLast` when both are given.
     */
    readonly highlight?: BarChartHighlight<Row>
    /** The tone of the chosen bars when the ink does not say enough, e.g. `danger` for the days that are nearly empty. */
    readonly highlightTone?: ChartTone
    /** A dashed line across the chart at a level (see `BarChartCapacity`). */
    readonly capacity?: BarChartCapacity
    /**
     * Writes each bar's value above it (through `formatY`). The grid and the numbers at the side then go, since they would say it twice, and `yAxisLabel` with them; in the quiet mode the
     * resting bars are a light grey, so the chosen one is what the eye meets. A capacity line passes behind the values. A value keeps to one line: for a handful of bars, in short words ("1.5 m"). Default false.
     */
    readonly showValues?: boolean
    /**
     * The quiet colour mode: every bar is one grey and a chosen one the ink, never an accent or a status tone, except the chosen bars when `highlightTone` is given (the one mark on the
     * screen that asks for the eye). Keeps a screen of several charts within the 10% accent budget.
     */
    readonly quiet?: boolean
}

/** The value over a bar, in the ink, on an edge of the surface's colour that parts it from a capacity line behind it. */
const VALUE_LABEL = { ...CAPACITY_LABEL, fill: "var(--foreground)", stroke: "var(--surface)", strokeWidth: 6, paintOrder: "stroke" } as const

/** The width a chart assumes before its container is measured (the server render and the first paint): the drawing then fills the container. */
export const INITIAL_WIDTH = 320

/**
 * Use when one amount per category or period is read by name; not when the shape over many dates matters: `AreaChart`.
 *
 * EXT (`@starci/grammar/core/ext/recharts`) - `BarChart`: one series of bars over a category or date axis. Responsive to its
 * container's width; the same look at 1440 and 390, only narrower. Use for charts only; an app never imports `recharts` itself.
 */
export const BarChart = <Row extends ChartRow>({
    data,
    xKey,
    yKey,
    tone = "accent",
    height = DEFAULT_CHART_HEIGHT,
    ariaLabel,
    emptyLabel,
    isLoading,
    highlightLast = false,
    highlight,
    highlightTone,
    capacity,
    showValues = false,
    quiet = false,
    ...axes
}: BarChartProps<Row>) => {
    const formatX = axes.formatX ?? asText
    const formatY = axes.formatY ?? asNumberText
    const hasMarks = highlight !== undefined || highlightTone !== undefined || quiet
    const fills: readonly string[] = hasMarks
        ? barMarkFills(data, xKey, { tone, isSaid: showValues, ...(highlight === undefined && highlightLast ? { highlight: (_row: Row, index: number) => index === data.length - 1 } : highlight === undefined ? {} : { highlight }), ...(highlightTone === undefined ? {} : { highlightTone }), quiet })
        : barFills(data.length, tone, highlightLast)
    const painted = hasMarks || highlightLast
    const last = highlightLast && highlight === undefined ? data.at(-1) : undefined
    const lastName = last === undefined ? ariaLabel : `${ariaLabel}, ${formatX(readX(last, xKey))}: ${formatY(readY(last, yKey))}`
    const name = capacity === undefined ? lastName : `${lastName}, ${capacity.label}: ${formatY(capacity.value)}`
    const yValues = [...data.map((row) => readY(row, yKey)), ...(capacity === undefined ? [] : [capacity.value])]
    return (
        <ChartFrame component="BarChart" ariaLabel={name} emptyLabel={emptyLabel} isLoading={isLoading} isEmpty={data.length === 0} height={height}>
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: INITIAL_WIDTH, height }}>
                <RechartsBarChart data={[...data]} margin={{ top: capacityMargin(capacity, showValues ? 24 : 8), right: 8, bottom: 0, left: 0 }}>
                    {cartesianParts(axes, xKey, undefined, yValues, showValues)}
                    {capacityLine(capacity)}
                    <Bar dataKey={(row: Row) => readY(row, yKey)} fill={chartToneColor(tone)} radius={CHART_BAR_RADIUS} maxBarSize={CHART_BAR_MAX} isAnimationActive={false}>
                        {painted ? fills.map((fill, index) => <Cell key={index} fill={fill} />) : null}
                        {showValues ? <LabelList dataKey={(row: Row) => readY(row, yKey)} position="top" formatter={(value: unknown) => (typeof value === "number" ? formatY(value).replaceAll(" ", "\u00a0") : "")} {...VALUE_LABEL} /> : null}
                    </Bar>
                </RechartsBarChart>
            </ResponsiveContainer>
        </ChartFrame>
    )
}
