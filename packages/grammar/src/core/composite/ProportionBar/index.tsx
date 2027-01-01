"use client"

import type { CSSProperties, ReactNode } from "react"
import { SkeletonPlaceholder } from "../../leaf/Skeleton/index.js"
import { ErrorView, LOADING_ROWS, type ErrorData } from "../../loadingState.js"
import { useIsLoading, useRegionOwnsBusy } from "../../regionScope.js"
import { BarFill, BarTrack } from "../../barTrack.js"
import type { NoChildren } from "../../tier.js"

/**
 * The tone of one part: a HeroUI status or brand token, so a part is told from the next by more than its place. `ink`, `neutral` and `muted` are the three greys, dark to pale:
 * they say nothing about a part, for a whole of many parts of which none is good or bad (a disk by kind of file).
 */
export type ProportionBarTone = "accent" | "info" | "success" | "warning" | "danger" | "neutral" | "ink" | "muted"

/** One part of the whole: a label, an amount, and what the amount reads as. */
export type ProportionBarPart = {
    readonly id: string
    /** What the part is, drawn in the legend. */
    readonly label: string
    /** The amount; each part is its share of the sum of all of them, or of `total` when the bar has one. A part of zero draws no segment but keeps its legend row. */
    readonly value: number
    /** How the amount reads in the legend (a formatted number); defaults to the number. */
    readonly valueLabel?: string
    /** The part's tone; the parts take accent, success, warning, danger and neutral in order when it is left out. */
    readonly tone?: ProportionBarTone
}

/** The legend row of what the parts leave of `total`: its words, and what the amount reads as. */
export type ProportionBarRest = {
    /** What is left, e.g. "Free". */
    readonly label: string
    /** How what is left reads in the legend (a formatted number); defaults to the number. */
    readonly valueLabel?: string
}

/** The track's height, HeroUI ProgressBar's own: sm 4px, md 8px (default), lg 12px, each at the vendor's corner for that size. */
export type ProportionBarSize = "sm" | "md" | "lg"

export type ProportionBarProps = NoChildren & {
    /** Names the bar for assistive technology, e.g. "Receivables by age". */
    readonly label: string
    readonly parts: readonly ProportionBarPart[]
    /**
     * The known whole the parts are measured against, in their unit (a storage quota): what they leave of it stays the empty track, never a part of its own.
     * Left out, zero, or under the parts' sum, the whole is their sum and the bar is full.
     */
    readonly total?: number
    /** Names what the parts leave of `total`: the last legend row, its dot in the track's colour. Drawn only while something is left. */
    readonly rest?: ProportionBarRest
    /** What shows in place of the bar when there is nothing to measure: the parts' sum is zero and there is no `total`. Required: a bar answers for its empty state. */
    readonly empty: ReactNode
    /** The first read has no data yet: one grey track, and the legend's rows at the size of their own words (three rows of the usual size when no part is known). Nothing wears a tone: no amount is known. */
    readonly isLoading?: boolean
    /** The read failed: this takes the bar's place. Loading comes first, then error, then empty. */
    readonly error?: ErrorData
    /** The track's height, HeroUI ProgressBar's: `md` (default, 8px), `sm` (4px) in a dense row, `lg` (12px). */
    readonly size?: ProportionBarSize
}

const SEQUENCE: readonly ProportionBarTone[] = ["accent", "success", "warning", "danger", "neutral"]

/** One row of the legend. While it loads its words are laid out and not seen, so the row, and the line it wraps to, is the one that comes. */
const LegendRow = ({ isLoading, tone, label, value }: { readonly isLoading: boolean; readonly tone: ProportionBarTone | "rest"; readonly label: string; readonly value: string }) => (
    <li className="starci-core-proportion-item">
        <span
            className="starci-core-proportion-dot"
            aria-hidden="true"
            {...(isLoading ? {} : tone === "rest" ? { "data-grammar-proportion-rest": "true" } : { "data-grammar-tone": tone })}
        />
        <span className="starci-core-proportion-label">{isLoading ? <SkeletonPlaceholder>{label}</SkeletonPlaceholder> : label}</span>
        <span className="starci-core-proportion-value">{isLoading ? value === "" ? null : <SkeletonPlaceholder>{value}</SkeletonPlaceholder> : value}</span>
    </li>
)

type SegmentStyle = CSSProperties & { readonly "--starci-core-proportion-share": string }

/**
 * Use when one whole is split in parts read as amounts, or filled against a quota (`total`, `rest`, never a neutral part for what is left); not when several wholes are compared: `SegmentBar`.
 *
 * One track split into segments, each part's share of the whole, with a legend under it (a dot in the part's tone, its label and
 * its amount as real text). With a `total` the parts fill only their share of it and the rest of the track stays empty. The track is HeroUI ProgressBar's (8px at md, its corner, never a pill). A list for assistive technology: every item reads "label, amount". It draws no axis, no percentage
 * and no animation; two or three parts of one whole are this, many columns on one scale are the ext `BarChart`.
 */
export const ProportionBar = ({ label, parts, total, rest, empty, isLoading: ownLoading, error, size = "md" }: ProportionBarProps) => {
    const isLoading = useIsLoading(ownLoading)
    const ownsBusy = useRegionOwnsBusy()
    if (!isLoading && error !== undefined) return <ErrorView error={error} />
    const sum = parts.reduce((amount, part) => amount + Math.max(0, part.value), 0)
    const whole = total !== undefined && Number.isFinite(total) ? Math.max(sum, total) : sum
    if (!isLoading && whole === 0) return <>{empty}</>
    const left = whole - sum
    const shown: readonly ProportionBarPart[] = isLoading && parts.length === 0
        ? Array.from({ length: LOADING_ROWS }, (_, index) => ({ id: `loading-${index}`, label: "", value: 1, valueLabel: "" }))
        : parts
    return (
        <div
            data-tier="composite"
            data-component="ProportionBar"
            className="starci-core-proportion-bar"
            data-size={size}
            {...(isLoading ? { "data-loading": "true", ...(ownsBusy ? {} : { "aria-busy": true }) } : {})}
        >
            <BarTrack className="starci-core-proportion-track" size={size}>
                {shown.map((part, index) => {
                    const share = isLoading ? 100 / shown.length : (Math.max(0, part.value) / whole) * 100
                    const style: SegmentStyle = { "--starci-core-proportion-share": `${share}%` }
                    return share === 0 ? null : (
                        <BarFill
                            key={part.id}
                            className="starci-core-proportion-segment"
                            style={style}
                            tone={part.tone ?? SEQUENCE[index % SEQUENCE.length]}
                            isSkeleton={isLoading}
                        />
                    )
                })}
            </BarTrack>
            <ul className="starci-core-proportion-legend" aria-label={label}>
                {shown.map((part, index) => (
                    <LegendRow key={part.id} isLoading={isLoading} tone={part.tone ?? SEQUENCE[index % SEQUENCE.length] ?? "neutral"} label={part.label} value={part.valueLabel ?? String(part.value)} />
                ))}
                {rest === undefined || (left === 0 && !(isLoading && sum === 0)) ? null : (
                    <LegendRow isLoading={isLoading} tone="rest" label={rest.label} value={rest.valueLabel ?? String(left)} />
                )}
            </ul>
        </div>
    )
}
