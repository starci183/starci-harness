"use client"

import { useRegionOwnsBusy, withRegionLoading } from "../../regionScope.js"
import { Label as HeroLabel, Meter as HeroMeter } from "@heroui/react"
import type { ComponentPropsWithRef } from "react"
import type { PresentationState } from "../../../common/state.js"
import { vendorStatusFor } from "../../overlayScope.js"
import { Skeleton } from "../Skeleton/index.js"
import { BarSegment } from "../../barTrack.js"
import type { NoChildren } from "../../tier.js"
import { useInBento } from "../../bentoContext.js"

/**
 * How many equal parts a segmented meter draws: a discrete count such as "2 of 3 capabilities".
 * A closed range, 2..12 - one part is a plain meter and more than twelve stops reading as a count.
 */
export type MeterSegments = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12

/**
 * How a meter's reading is judged: a PresentationState, or `foreground`, a measure painted in HeroUI's `--foreground` text
 * colour on the default track. `neutral` keeps the accent fill (a measurement fill, contexts/ui/structure/accent/fill.yaml); `foreground` is the reading that
 * spends no accent, for a screen whose one accent mass is its commit (contexts/ui/structure/accent/budget.yaml, the red budget), such as a usage quota beside it.
 */
export type MeterTone = PresentationState | "foreground"

export type MeterProps = NoChildren & {
    /** What the gauge measures. Visible by default and wired as the meter's accessible name. */
    readonly label: string
    readonly value: number
    readonly minValue?: number
    readonly maxValue?: number
    /** App-resolved reading, e.g. "3.2 of 5 GB". Defaults to the platform percentage. */
    readonly valueLabel?: string
    /** How the reading should be judged. It colours the fill; it never replaces the label. `foreground` spends no accent. */
    readonly tone?: MeterTone
    /** Hide the drawn label and reading but keep the accessible name. */
    readonly isLabelHidden?: boolean
    /**
     * Draw the track as this many equal, separately rounded segments instead of one continuous fill.
     * The track spans the full width of its container, like a Progress track, at HeroUI's h-1
     * (0.25rem, 4px; the plain meter is h-2); segments sit 0.25rem apart. The reading becomes a whole count: `value`, `minValue` and `maxValue` are rounded
     * to integers and the value clamped into range, and `round((value - min) / (max - min) * segments)`
     * segments fill. The segments are presentational (`aria-hidden`): the one `role="meter"` keeps the
     * accessible name and `aria-value*`. Out-of-range counts from untyped callers clamp to 2..12.
     */
    readonly segments?: MeterSegments
    /**
     * Initial unresolved reading (contexts/ui/state/loading-and-failed.yaml), the twin of `Progress isLoading`: the `label` stays real text, the
     * bar is a static Skeleton bar of the track height, and no `role="meter"`, value or reading is announced (a skeleton is
     * not a zero measurement). The geometry is `aria-hidden`; the root is `aria-busy`. `value`, `tone` and `segments` are ignored.
     */
    readonly isLoading?: boolean
    /**
     * The reading's voice (0.46.0). `default`: the label in the foreground, 14 / 500. `muted`: the quiet reading of a secondary gauge (a usage line at the foot of a rail): the label and the
     * value muted, 12 / 400. It colours words, never the fill (`tone` does).
     */
    readonly labelTone?: "default" | "muted"
    /** `sm` is HeroUI's thin track (h-1, 0.25rem) for a gauge inside dense rows; `md` (default) is the h-2 track. */
    readonly size?: MeterSize
}

export type MeterSize = "sm" | "md"

const MIN_SEGMENTS = 2
const MAX_SEGMENTS = 12

/**
 * The vendor colour of a tone. A neutral or pending reading is a measurement fill and takes the accent (contexts/ui/structure/accent/fill.yaml);
 * `foreground` takes HeroUI's `default` colour, its nearest variant, and the Common rule paints it `--foreground` exactly.
 */
const meterColorFor = (tone: MeterTone) => {
    if (tone === "foreground") return "default"
    const status = vendorStatusFor(tone)
    return status === "default" ? "accent" : status
}

/** A whole segment count in 2..12, whatever an untyped caller passed. */
const clampSegments = (segments: number) => Math.min(MAX_SEGMENTS, Math.max(MIN_SEGMENTS, Math.round(Number.isFinite(segments) ? segments : MIN_SEGMENTS)))

/** A segmented meter reads whole counts; a non-finite bound falls back to the plain default. */
const wholeNumber = (value: number, fallback: number) => (Number.isFinite(value) ? Math.round(value) : fallback)

/**
 * LEAF - `Meter`: a static reading inside a known range (`role="meter"`).
 *
 * The role is exactly `meter` (ARIA 1.2), never React Aria's `"meter progressbar"` fallback list:
 * validators resolve a role list to an unsupported token and reject the `aria-value*` attributes
 * (axe 4.13 `aria-allowed-attr`), while every current engine exposes `meter` (Chromium, WebKit
 * and Gecko map it to a level indicator / progress bar natively).
 *
 * Unlike `Progress`, a meter is not work moving toward completion. Tone is a PresentationState and is
 * echoed on `data-grammar-tone` for family treatments. `segments` draws a discrete count (3 of 3,
 * 2 of 3) as equal segments on the same track; the root echoes the count on
 * `data-grammar-meter-segments` and each segment its state on `data-grammar-meter-segment`.
 */
const renderMeterRoot = (domProps: ComponentPropsWithRef<"div">) => <div {...domProps} role="meter" />

const MeterInner = ({
    label,
    value,
    minValue = 0,
    maxValue = 100,
    valueLabel,
    tone = "neutral",
    isLabelHidden = false,
    segments,
    isLoading = false,
    size = "md",
    labelTone = "default",
}: MeterProps) => {
    const ownsBusy = useRegionOwnsBusy()
    const inBento = useInBento()
    if (isLoading) {
        return (
            <div
                data-tier="leaf"
                data-component="Meter"
                data-loading="true"
                data-size={size}
                data-grammar-skeleton="true"
                data-grammar-label-tone={labelTone}
                data-grammar-tone="neutral"
                {...(ownsBusy ? {} : { "aria-busy": true })}
                className="starci-core-meter starci-core-meter-skeleton"
            >
                <span className="starci-core-meter-header">
                    <span className={isLabelHidden ? "starci-core-meter-label starci-core-form-label--screen-reader" : "starci-core-meter-label"}>{label}</span>
                </span>
                <span aria-hidden="true" data-slot="meter-track" className="starci-core-meter-skeleton-bar"><Skeleton shape="rect" /></span>
            </div>
        )
    }
    const color = meterColorFor(tone)
    const count = segments === undefined ? undefined : clampSegments(segments)
    const min = count === undefined ? minValue : wholeNumber(minValue, 0)
    const max = count === undefined ? maxValue : Math.max(min + 1, wholeNumber(maxValue, 100))
    const reading = count === undefined ? value : Math.min(max, Math.max(min, wholeNumber(value, min)))
    const filled = count === undefined ? 0 : Math.round(((reading - min) / (max - min)) * count)
    return (
        <HeroMeter
            data-tier="leaf"
            data-component="Meter"
            data-grammar-tone={tone}
            data-grammar-label-tone={labelTone}
            data-grammar-in-bento={inBento ? "" : undefined}
            data-size={size}
            value={reading}
            minValue={min}
            maxValue={max}
            {...(count === undefined ? {} : { "data-grammar-meter-segments": count })}
            {...(valueLabel === undefined ? {} : { valueLabel })}
            {...(isLabelHidden ? { "aria-label": label } : {})}
            color={color}
            size={size}
            className="starci-core-meter"
            render={renderMeterRoot}
        >
            {isLabelHidden ? null : (
                <span className="starci-core-meter-header">
                    <HeroLabel className="starci-core-meter-label">{label}</HeroLabel>
                    <HeroMeter.Output className="starci-core-meter-output" />
                </span>
            )}
            {count === undefined ? (
                <HeroMeter.Track className="starci-core-meter-track">
                    <HeroMeter.Fill className="starci-core-meter-fill" />
                </HeroMeter.Track>
            ) : (
                <HeroMeter.Track className="starci-core-meter-track starci-core-meter-segments">
                    {Array.from({ length: count }, (_, index) => (
                        <BarSegment
                            key={index}
                            className="starci-core-meter-segment"
                            isFilled={index < filled}
                            dataAttrs={{ "data-grammar-meter-segment": index < filled ? "filled" : "empty" }}
                        />
                    ))}
                </HeroMeter.Track>
            )}
        </HeroMeter>
    )
}

export const Meter = withRegionLoading(MeterInner)
