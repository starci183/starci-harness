"use client"

import { withRegionLoading } from "../../regionScope.js"
import type { CustomTone } from "../../../common/tones.js"
import { useCustomTone } from "../../useCustomTone.js"
import { ProgressBar, skeletonVariants } from "@heroui/react"
import { BarSegment } from "../../barTrack.js"
import type { NoChildren } from "../../tier.js"

/**
 * The colour of the fill: the meaning of what is measured. `accent` is the default; `foreground` is HeroUI's text colour,
 * a bar that spends no accent beside a screen's one commit. HeroUI's palette tones, and any tone the app declared
 * in `GrammarToneRegistry`.
 */
export type ProgressTone = "accent" | "foreground" | "info" | "success" | "warning" | "danger" | CustomTone
const BUILT_IN_TONES: readonly string[] = ["accent", "foreground", "info", "success", "warning", "danger"]

/** `foreground` takes HeroUI's `default` colour, its nearest variant; the Common rule paints it `--foreground` exactly. */
const vendorColorOf = (tone: ProgressTone) => (tone === "foreground" ? { color: "default" as const } : {})

export type ProgressProps = NoChildren & {
    /** What the bar measures. Required because the visible bar has no drawn label. */
    readonly label: string
    /** Completion from 0 to 100. Validation remains with the resolving application. */
    readonly value?: number
    /** True when completion percentage is not yet measurable (indeterminate progress bar). */
    readonly isIndeterminate?: boolean
    /** Initial unresolved-content geometry, not a zero-valued measurement. */
    readonly isLoading?: boolean
    /**
     * Step mode: one segment per step at the bar's own height. `completed` counts the filled segments; `value` is ignored in this mode.
     * In Core, in the `accent` (default) or `success` tone, the filled ones are green and the one after them is the step in hand, blue: a run at
     * step 2 of 4 passes `completed: 1`.
     */
    readonly steps?: { readonly total: number; readonly completed: number }
    /**
     * The spoken reading, e.g. "56 of 120 chunks, paused". In step mode it defaults to "completed / total"; on a bar it is
     * `aria-valuetext`, and without it a screen reader reads the percentage.
     */
    readonly valueText?: string
    /** The fill colour, from what the bar measures (a paused job `warning`, a failed one `danger`, a quota `foreground`). Defaults to `accent`. */
    readonly tone?: ProgressTone
}

/**
 * Fluid width and the resting bar's height are SHIPPED by `.starci-core-progress` in
 * `src/common/styles.css`, keyed by `data-loading`.
 */
const SKELETON_CLASS_NAME = skeletonVariants({ animationType: "shimmer" }).base({
    className: "starci-core-progress",
})

/** Accessible, full-width completion bar with an inert initial-loading shape. */
const ProgressInner = ({ label, value = 0, isIndeterminate = false, isLoading = false, steps, valueText, tone = "accent" }: ProgressProps) => {
    const custom = useCustomTone(tone, BUILT_IN_TONES)
    if (steps !== undefined && !isLoading) {
        const total = Math.max(1, Math.round(steps.total))
        const completed = Math.min(total, Math.max(0, Math.round(steps.completed)))
        return (
            <ProgressBar
                aria-label={label}
                size="sm"
                minValue={0}
                maxValue={total}
                value={completed}
                valueLabel={valueText ?? `${completed} / ${total}`}
                data-tier="leaf"
                data-component="Progress"
                data-loading="false"
                data-grammar-progress-mode="steps"
                data-grammar-progress-tone={tone}
                {...vendorColorOf(tone)}
                ref={custom.ref as never}
                {...custom.attrs}
                className="starci-core-progress"
            >
                <ProgressBar.Track className="starci-core-progress-steps" style={{ gridTemplateColumns: `repeat(${total}, minmax(0, 1fr))` }}>
                    {Array.from({ length: total }, (_, index) => (
                        <BarSegment
                            key={index}
                            className="starci-core-progress-step"
                            isFilled={index < completed}
                            dataAttrs={{ "data-grammar-progress-step": index < completed ? "done" : index === completed ? "current" : "todo" }}
                        />
                    ))}
                </ProgressBar.Track>
            </ProgressBar>
        )
    }
    if (isLoading) {
        return (
            <span
                data-tier="leaf"
                data-component="Progress"
                data-loading="true"
                aria-hidden
                // Fluid width. The resting bar's 0.5rem height is a fixed
                // height.
                className={SKELETON_CLASS_NAME}
            />
        )
    }

    return (
        <ProgressBar
            data-tier="leaf"
            data-component="Progress"
            data-loading="false"
            aria-label={label}
            {...(isIndeterminate ? { isIndeterminate: true as const, "data-indeterminate": "true" } : { value, minValue: 0, maxValue: 100 })}
            {...(valueText === undefined ? {} : { valueLabel: valueText })}
            data-grammar-progress-tone={tone}
            {...vendorColorOf(tone)}
            ref={custom.ref as never}
            {...custom.attrs}
            size="sm"
            // Fluid width.
            className="starci-core-progress"
        >
            <ProgressBar.Track>
                <ProgressBar.Fill />
            </ProgressBar.Track>
        </ProgressBar>
    )
}

/**
 * Accessible, full-width completion bar with an inert initial-loading shape.
 * Use for work that ends, as a share, counted `steps` or unknown; not for a level against a limit: `Meter`; named stages: `Stepper`. Full only once the system confirmed success.
 */
export const Progress = withRegionLoading(ProgressInner)
