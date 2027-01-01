"use client"

import { ReferenceLine } from "recharts"
import type { BarChartCapacity } from "./BarChart.js"
import { CHART_TEXT_FILL, CHART_TEXT_STYLE } from "./tokens.js"

export const CAPACITY_LABEL = { fill: CHART_TEXT_FILL, ...CHART_TEXT_STYLE } as const

/** The dashes of the line, in the plot and in the key beside its label. */
const DASH = { stroke: CHART_TEXT_FILL, strokeDasharray: "4 4" } as const

/** The band over the plot that holds the label: the text's own line and a step under it. */
const LABEL_BAND = 24
const LABEL_BASELINE = 14
const KEY = { length: 16, gap: 8, lift: 4 } as const

/** The top margin of a chart: the band of the label when it has a line, over the room its own marks need (`marks`, the values above the bars). */
export const capacityMargin = (capacity: BarChartCapacity | undefined, marks: number): number => (capacity === undefined ? marks : LABEL_BAND + (marks > KEY.gap ? marks : 0))

type LabelProps = { readonly label: string; readonly viewBox?: { readonly x?: number; readonly width?: number } }

/**
 * The label stands over the plot, at its end, wherever the line runs: beside the line it lay on whatever bar or area passed there. A few dashes of the line before the plot's edge say
 * what the words name.
 */
const CapacityLabel = ({ label, viewBox }: LabelProps) => {
    const end = (viewBox?.x ?? 0) + (viewBox?.width ?? 0)
    const keyY = LABEL_BASELINE - KEY.lift
    return (
        <g>
            <text x={end - KEY.length - KEY.gap} y={LABEL_BASELINE} textAnchor="end" {...CAPACITY_LABEL}>{label}</text>
            <line x1={end - KEY.length} x2={end} y1={keyY} y2={keyY} {...DASH} />
        </g>
    )
}

/** The level line of a chart and its label. A function and not a component: the chart reads its children by type. */
export const capacityLine = (capacity: BarChartCapacity | undefined) => capacity === undefined ? null : (
    <ReferenceLine y={capacity.value} {...DASH} ifOverflow="extendDomain" label={<CapacityLabel label={capacity.label} />} />
)
