"use client"

import { useIsLoading } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"

/** The tile size ramp (`contexts/ui/scale.md`): `row` (40px) beside a step row or card, `head` (48px) beside a section head. */
export type StepDiscSize = "row" | "head"

/** `neutral` for an ordinary step; `accent` for the focal step of a sequence. */
export type StepDiscTone = "neutral" | "accent"

export type StepDiscProps = NoChildren & {
    /** One-based step number, clamped to a whole number between 1 and 99. */
    readonly step: number
    /** Tile size on the Grammar tile ramp (`row` 40px default, `head` 48px). */
    readonly size?: StepDiscSize
    /** `neutral` (default) or `accent` when this step is the focal step of its sequence. */
    readonly tone?: StepDiscTone
    /** Optional accessible name when the disc stands without an adjacent step heading; omitted marks it decorative. */
    readonly ariaLabel?: string
    /** Renders a static shimmering circle of the exact same size while step content loads. */
    readonly isLoading?: boolean
}

const clampStep = (step: number): number => {
    const whole = Number.isFinite(step) ? Math.trunc(step) : 1
    return Math.min(99, Math.max(1, whole))
}

/**
 * A round numbered disc marking one step's position on the tile size ramp (`row` 40px or `head` 48px).
 * Unlike `IconTile step` (which is fixed at 20px for inline checklists) and `LeadingNumber` (plain text `1.`),
 * `StepDisc` stands as a numbered anchor on step cards, numbered lists and `StepSequence` stages.
 */
export const StepDisc = ({
    step,
    size = "row",
    tone = "neutral",
    ariaLabel,
    isLoading: ownLoading,
}: StepDiscProps) => {
    const isLoading = useIsLoading(ownLoading)
    const number = clampStep(step)
    return (
        <span
            className="starci-core-step-disc"
            data-component="StepDisc"
            data-tier="leaf"
            data-contract="STATE-8"
            data-size={size}
            data-tone={tone}
            {...(isLoading ? { "data-loading": "true" } : {})}
            {...(ariaLabel !== undefined && !isLoading ? { role: "img", "aria-label": ariaLabel } : { "aria-hidden": true })}
        >
            {isLoading ? null : number}
        </span>
    )
}
