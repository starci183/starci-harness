"use client"

import type { BarChartCapacity } from "./BarChart.js"
import { CAPACITY_LABEL } from "./capacityLine.js"

/** The room between a bar's top and its value, and between a capacity line and the value lifted over it. */
const GAP = 5
/** The height of a value over its baseline, with a little air. */
const RISE = 16

type Box = { readonly x?: number; readonly y?: number; readonly width?: number; readonly height?: number }
type DrawnValue = { readonly value?: unknown; readonly viewBox?: unknown }

const numberOf = (value: unknown): number => (typeof value === "number" ? value : 0)

/** Where the level line runs, read from the bar itself: its foot is 0 and its height is its value. Undefined for a bar with no height, which has no scale to read. */
const lineOf = (capacity: BarChartCapacity | undefined, value: number, top: number, height: number): number | undefined =>
    capacity === undefined || value <= 0 || height <= 0 ? undefined : top + height - (capacity.value / value) * height

/** The value over a bar, in the ink, on one line. A capacity line that would run through it lifts it over the line. */
export const barValue = (formatY: (value: number) => string, capacity: BarChartCapacity | undefined) => ({ value, viewBox }: DrawnValue) => {
    if (typeof value !== "number") return null
    const box = (viewBox ?? {}) as Box
    const top = numberOf(box.y)
    const line = lineOf(capacity, value, top, numberOf(box.height))
    const baseline = top - GAP
    const isCrossed = line !== undefined && line < top && line > baseline - RISE
    return <text x={numberOf(box.x) + numberOf(box.width) / 2} y={isCrossed ? line - GAP : baseline} textAnchor="middle" {...CAPACITY_LABEL} fill="var(--foreground)">{formatY(value)}</text>
}
