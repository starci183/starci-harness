"use client"

import { IconTile } from "../../leaf/IconTile/index.js"
import { Skeleton } from "../../leaf/Skeleton/index.js"
import { useIsLoading, useRegionOwnsBusy } from "../../regionScope.js"
import { StepHostContext } from "../../stepHostContext.js"
import type { NoChildren } from "../../tier.js"

/** What is true about the relationship between steps: independent `ordered` steps, `chained` stages, or a repeating `cycle`. */
export type StepSequenceRelation = "ordered" | "chained" | "cycle"

/** Reading axis on wide viewports; horizontal sequences stack automatically on narrow viewports. */
export type StepSequenceOrientation = "horizontal" | "vertical"

/** One labelled key-value fact attached to a stage (e.g. owner, output, duration). */
export type StepSequenceFact = {
    readonly label: string
    readonly value: string
}

/** One numbered step in a sequence. */
export type StepSequenceItem = {
    readonly id: string
    readonly title: string
    readonly description?: string
    /** Optional owner, output or status note at the foot of the step. */
    readonly meta?: string
    /** Optional key-value facts belonging to this stage. */
    readonly facts?: ReadonlyArray<StepSequenceFact>
}

export type StepSequenceProps = NoChildren & {
    /** Accessible name for the ordered list landmark. */
    readonly label: string
    readonly steps: ReadonlyArray<StepSequenceItem>
    /** Fact describing how steps relate: `ordered` (default), `chained` (linked stages), or `cycle` (last step returns to first). */
    readonly relation?: StepSequenceRelation
    /** Reading axis on wide viewports (`horizontal` default; stacks vertically on narrow viewports). */
    readonly orientation?: StepSequenceOrientation
    /** The `id` of the focal step in the sequence (e.g. the key responsibility stage). */
    readonly focalStepId?: string
    /** Sentence explaining how the last step feeds back into the first (rendered when `relation="cycle"`). */
    readonly cycleNote?: string
    /** Optional shared note standing under the whole sequence. */
    readonly footerNote?: string
    /** Skeleton parity: keeps known titles, shimmers tiles and unresolved bodies, sets `aria-busy`. */
    readonly isLoading?: boolean
}

const PLACEHOLDERS = 3

/**
 * An ordered sequence of numbered steps that optionally connects stages (`relation="chained"`) or closes
 * into a repeating cycle (`relation="cycle"`). Composes `IconTile` (`step` arm) via `StepHostContext`
 * (`row` size on the Grammar tile ramp, `tone="accent"` for the focal step). Unlike `Stepper` (which tracks
 * live progress across a form or run with `currentStepId`), `StepSequence` presents a timeless sequence of
 * numbered stages.
 */
export const StepSequence = ({
    label,
    steps,
    relation = "ordered",
    orientation = "horizontal",
    focalStepId,
    cycleNote,
    footerNote,
    isLoading: ownLoading,
}: StepSequenceProps) => {
    const isLoading = useIsLoading(ownLoading)
    const ownsBusy = useRegionOwnsBusy()
    const synthetic = isLoading && steps.length === 0
    if (!isLoading && steps.length === 0) return null
    const shown: ReadonlyArray<StepSequenceItem> = synthetic
        ? Array.from({ length: PLACEHOLDERS }, (_, index) => ({ id: `loading-${index}`, title: "" }))
        : steps

    return (
        <StepHostContext.Provider value="row">
            <div
                className="starci-core-step-sequence"
                data-component="StepSequence"
                data-tier="composite"
                data-contract="HIERARCHY-3 STATE-8"
                data-grammar-step-relation={relation}
                data-grammar-orientation={orientation}
                {...(isLoading ? { "data-loading": "true", ...(ownsBusy ? {} : { "aria-busy": true }) } : {})}
            >
                <ol className="starci-core-step-sequence-list" aria-label={label}>
                    {shown.map((item, index) => {
                        const isFocal = !isLoading && focalStepId !== undefined && item.id === focalStepId
                        const isLast = index === shown.length - 1
                        return (
                            <li
                                key={item.id}
                                className="starci-core-step-sequence-item"
                                data-grammar-step-focal={isFocal ? "true" : undefined}
                            >
                                <div className="starci-core-step-sequence-head">
                                    <IconTile step={index + 1} tone={isFocal ? "accent" : "neutral"} isLoading={isLoading} />
                                    {relation === "chained" && !isLast ? (
                                        <span className="starci-core-step-sequence-connector" aria-hidden="true" />
                                    ) : null}
                                </div>
                                <div className="starci-core-step-sequence-body">
                                    <p className="starci-core-step-sequence-title">
                                        {synthetic ? <Skeleton shape="text" /> : item.title}
                                    </p>
                                    {item.description !== undefined && item.description !== "" ? (
                                        <p className="starci-core-step-sequence-description">
                                            {isLoading ? <Skeleton shape="text" /> : item.description}
                                        </p>
                                    ) : null}
                                    {item.meta !== undefined && item.meta !== "" ? (
                                        <p className="starci-core-step-sequence-meta">
                                            {isLoading ? <Skeleton shape="text" /> : item.meta}
                                        </p>
                                    ) : null}
                                    {item.facts !== undefined && item.facts.length > 0 ? (
                                        <dl className="starci-core-step-sequence-facts">
                                            {item.facts.map((fact) => (
                                                <div key={fact.label} className="starci-core-step-sequence-fact">
                                                    <dt className="starci-core-step-sequence-fact-label">{fact.label}</dt>
                                                    <dd className="starci-core-step-sequence-fact-value">
                                                        {isLoading ? <Skeleton shape="text" /> : fact.value}
                                                    </dd>
                                                </div>
                                            ))}
                                        </dl>
                                    ) : null}
                                </div>
                            </li>
                        )
                    })}
                </ol>
                {relation === "cycle" && cycleNote !== undefined && cycleNote !== "" ? (
                    <p className="starci-core-step-sequence-cycle">
                        <span className="starci-core-step-sequence-cycle-rule" aria-hidden="true" />
                        <span className="starci-core-step-sequence-cycle-note">{cycleNote}</span>
                        <span className="starci-core-step-sequence-cycle-rule" aria-hidden="true" />
                    </p>
                ) : null}
                {footerNote !== undefined && footerNote !== "" ? (
                    <p className="starci-core-step-sequence-footer">{footerNote}</p>
                ) : null}
            </div>
        </StepHostContext.Provider>
    )
}
