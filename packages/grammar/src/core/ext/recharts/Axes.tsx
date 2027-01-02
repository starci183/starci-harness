"use client"

import { CartesianGrid, Tooltip, XAxis, YAxis } from "recharts"
import { ChartTooltip, asNumberText, asText, type ChartFormatters } from "./shared.js"
import { CHART_AXIS_STROKE, CHART_GRID_STROKE, CHART_TEXT_FILL, CHART_TEXT_STYLE } from "./tokens.js"

const TICK = { fill: CHART_TEXT_FILL, style: CHART_TEXT_STYLE } as const
const AXIS_LABEL_STYLE = { fill: CHART_TEXT_FILL, ...CHART_TEXT_STYLE } as const

export type ChartAxisProps = ChartFormatters & {
    /** Title of the x axis (e.g. "Week"). None when omitted. */
    readonly xAxisLabel?: string
    /** Title of the y axis (e.g. "Orders"). None when omitted. */
    readonly yAxisLabel?: string
    /** The series name shown before its value in the tooltip. Left out, a single series shows its value alone. */
    readonly seriesLabel?: string
}

const X_HEIGHT = 28
const X_HEIGHT_TITLED = 48
const Y_WIDTH = 48
const Y_WIDTH_TITLED = 72

/**
 * Round ticks from 0 to the first round step at or over `peak`: four or five steps of 1, 2 or 5 times a power of ten (whole numbers only when every value is whole), so the axis never
 * reads 0.55, 1.1, 1.65 off a raw maximum. Undefined when there is nothing above zero to scale, or a value below it.
 */
export const roundTicks = (values: readonly number[]): readonly number[] | undefined => {
    const peak = Math.max(0, ...values)
    if (!Number.isFinite(peak) || peak <= 0 || values.some((value) => value < 0)) return undefined
    const rough = peak / 4
    const power = 10 ** Math.floor(Math.log10(rough))
    const nice = ([1, 2, 5, 10].find((factor) => factor * power >= rough) ?? 10) * power
    const step = values.every(Number.isInteger) ? Math.max(1, nice) : nice
    return Array.from({ length: Math.ceil(peak / step) + 1 }, (_unused, index) => Number((index * step).toPrecision(12)))
}

/**
 * The grid, the two axes and the tooltip of a cartesian chart, in tokens: keyed children for the recharts chart to read. `seriesLabels`
 * names each series of a chart with several, in the order they are drawn. `isSaid`: every mark says its own value, so the scale is kept but not drawn (no grid, no numbers at the side).
 */
export const cartesianParts = (
    { formatX = asText, formatY = asNumberText, xAxisLabel, yAxisLabel, seriesLabel }: ChartAxisProps,
    xKey: string,
    seriesLabels?: readonly string[],
    yValues?: readonly number[],
    isSaid = false,
) => {
    const ticks = yValues === undefined ? undefined : roundTicks(yValues)
    return [
    ...(isSaid ? [] : [<CartesianGrid key="grid" vertical={false} stroke={CHART_GRID_STROKE} />]),
    <XAxis
        key="x"
        dataKey={xKey}
        tick={TICK}
        tickLine={false}
        axisLine={isSaid ? false : { stroke: CHART_AXIS_STROKE }}
        tickFormatter={(value: string | number) => formatX(value)}
        height={xAxisLabel === undefined ? X_HEIGHT : X_HEIGHT_TITLED}
        {...(xAxisLabel === undefined ? {} : { label: { value: xAxisLabel, position: "insideBottom", style: AXIS_LABEL_STYLE } })}
    />,
    <YAxis
        key="y"
        hide={isSaid}
        tick={TICK}
        tickLine={false}
        axisLine={false}
        {...(ticks === undefined ? {} : { ticks: [...ticks], domain: [0, ticks.at(-1) ?? 0] as [number, number] })}
        tickFormatter={(value: number) => formatY(value)}
        width={yAxisLabel === undefined ? Y_WIDTH : Y_WIDTH_TITLED}
        {...(yAxisLabel === undefined ? {} : { label: { value: yAxisLabel, angle: -90, position: "insideLeft", style: { ...AXIS_LABEL_STYLE, textAnchor: "middle" } } })}
    />,
    <Tooltip
        key="tip"
        cursor={{ stroke: CHART_GRID_STROKE, fill: "var(--default)" }}
        content={<ChartTooltip formatX={formatX} formatY={formatY} {...(seriesLabel === undefined ? {} : { seriesLabel })} {...(seriesLabels === undefined ? {} : { seriesLabels })} />}
    />,
]
}
