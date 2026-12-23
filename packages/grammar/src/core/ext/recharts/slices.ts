import { chartCategoryTone, type ChartTone } from "./tokens.js"
import type { DonutSegment, DonutSlice } from "./DonutChart.js"

// The measures and slices of a donut: plain values, which a server component can read too.

/** The most parts a ring draws: the five categorical tones, then Other in the muted tone. */
export const DONUT_MAX_SEGMENTS = 6

export const DEFAULT_DONUT_SIZE = 160

export const DEFAULT_OTHER_LABEL = "Other"

/**
 * The ring's thickness in px: HeroUI ProgressBar's md track (h-2, `--grammar-bar-md`; ramps.css "BARS"), so a ring and a bar of one
 * screen are one weight. Recharts takes the radius as a number, so the step is written here, at the vendor's 0.25rem spacing.
 */
export const DONUT_RING_WIDTH = 8

/** Whole percents that add up to 100 (largest remainder), so a legend never reads 99% or 101%. */
const wholePercents = (values: readonly number[]): number[] => {
    const total = values.reduce((sum, value) => sum + value, 0)
    if (total <= 0) return values.map(() => 0)
    const exact = values.map((value) => (value / total) * 100)
    const floors = exact.map(Math.floor)
    let left = 100 - floors.reduce((sum, value) => sum + value, 0)
    const byRemainder = exact.map((value, index) => ({ index, remainder: value - Math.floor(value) })).sort((a, b) => b.remainder - a.remainder || a.index - b.index)
    for (const { index } of byRemainder) {
        if (left <= 0) break
        floors[index] = (floors[index] ?? 0) + 1
        left -= 1
    }
    return floors
}

/**
 * The parts a ring draws: the positive segments, and past `maxSegments` the largest `maxSegments - 1` kept in the app's order with the
 * rest folded into one Other part (muted, last). A segment without a tone takes the categorical order by its drawn place.
 */
export const donutSlices = (data: readonly DonutSegment[], maxSegments: number = DONUT_MAX_SEGMENTS, otherLabel: string = DEFAULT_OTHER_LABEL): DonutSlice[] => {
    const cap = Math.min(DONUT_MAX_SEGMENTS, Math.max(2, Math.floor(maxSegments)))
    const parts = data.filter((segment) => Number.isFinite(segment.value) && segment.value > 0)
    let kept: readonly DonutSegment[] = parts
    let other = 0
    if (parts.length > cap) {
        const largest = new Set(
            parts
                .map((segment, index) => ({ segment, index }))
                .sort((a, b) => b.segment.value - a.segment.value || a.index - b.index)
                .slice(0, cap - 1)
                .map(({ index }) => index),
        )
        kept = parts.filter((_, index) => largest.has(index))
        other = parts.filter((_, index) => !largest.has(index)).reduce((sum, segment) => sum + segment.value, 0)
    }
    const drawn = [
        ...kept.map((segment, index) => ({ label: segment.label, value: segment.value, tone: segment.tone ?? chartCategoryTone(index), isOther: false })),
        ...(other > 0 ? [{ label: otherLabel, value: other, tone: "default" as ChartTone, isOther: true }] : []),
    ]
    const percents = wholePercents(drawn.map(({ value }) => value))
    return drawn.map((slice, index) => ({ ...slice, percent: percents[index] ?? 0 }))
}
