"use client"

import { Fragment } from "react"

import { Avatar, type AvatarKind } from "../../leaf/Avatar/index.js"
import { Icon } from "../../leaf/Icon/index.js"
import { HeroExclamationTriangle } from "../../leaf/Icon/heroicons.js"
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

/** Who or what stands behind a step (the person, agent or brand that owns it): drawn as an `Avatar` beside the step number. */
export type StepSequenceAvatar = {
    /** The owner's name: the avatar's accessible name and, without `src`, its initials. */
    readonly name: string
    readonly src?: string
    /** `person` (default), `agent` or `logo`, as `Avatar` takes it. */
    readonly kind?: AvatarKind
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
    /** Optional owner of the step (a team member, an agent, a brand), drawn as an `Avatar` beside its number. */
    readonly avatar?: StepSequenceAvatar
}

/**
 * One stage of a chain (`relation="chained"`). `gap` states what is missing between this stage and the next one: a hole in the chain (a handoff
 * nobody owns, a step done by hand). It stands between the two stages as its own item of the list, marked with the warning tone; the last stage
 * has no next one, so its `gap` is never drawn.
 */
export type StepSequenceStage = StepSequenceItem & {
    readonly gap?: string
}

/** The steps and how they relate: only a chain of stages (`chained`) can have holes between its stages. */
type StepSequenceSteps =
    | {
        readonly steps: ReadonlyArray<StepSequenceStage>
        /** Fact describing how steps relate: `chained` (linked stages, each may state the `gap` after it). */
        readonly relation: "chained"
    }
    | {
        readonly steps: ReadonlyArray<StepSequenceItem>
        /** Fact describing how steps relate: `ordered` (default) or `cycle` (last step returns to first). */
        readonly relation?: "ordered" | "cycle"
    }

export type StepSequenceProps = NoChildren & StepSequenceSteps & {
    /** Accessible name for the ordered list landmark. */
    readonly label: string
    /** Reading axis on wide viewports (`horizontal` default; stacks vertically on narrow viewports). */
    readonly orientation?: StepSequenceOrientation
    /** The `id` of the focal step in the sequence (e.g. the key responsibility stage). */
    readonly focalStepId?: string
    /**
     * The `id` of the step the reader is on now, while the sequence is narrated one step at a time (a scroll story pinned in a `ScrollStage`, a
     * walkthrough): that step is lit (accent number, accent edge, `aria-current="step"`) and every other step fades. Omit it and no step fades.
     */
    readonly currentStepId?: string
    /** Sentence explaining how the last step feeds back into the first (rendered when `relation="cycle"`). */
    readonly cycleNote?: string
    /** Optional shared note standing under the whole sequence. */
    readonly footerNote?: string
    /** Skeleton parity: keeps known titles, shimmers tiles and unresolved bodies, sets `aria-busy`. */
    readonly isLoading?: boolean
}

const PLACEHOLDERS = 3

/**
 * Use when numbered stages are only read, with no time; not when a run or a form is in progress: `Stepper`.
 *
 * An ordered sequence of numbered steps that optionally connects stages (`relation="chained"`, with the holes between them
 * stated by each stage's `gap`) or closes into a repeating cycle (`relation="cycle"`). A step may name its owner (`avatar`), and a narrated
 * sequence (`currentStepId`) lights the step the reader is on and fades the others. Composes `IconTile` (`step` arm) via `StepHostContext`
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
    currentStepId,
    cycleNote,
    footerNote,
    isLoading: ownLoading,
}: StepSequenceProps) => {
    const isLoading = useIsLoading(ownLoading)
    const ownsBusy = useRegionOwnsBusy()
    const synthetic = isLoading && steps.length === 0
    if (!isLoading && steps.length === 0) return null
    const shown: ReadonlyArray<StepSequenceStage> = synthetic
        ? Array.from({ length: PLACEHOLDERS }, (_, index) => ({ id: `loading-${index}`, title: "" }))
        : steps
    const isNarrated = !isLoading && currentStepId !== undefined && shown.some((item) => item.id === currentStepId)

    return (
        <StepHostContext.Provider value="row">
            <div
                className="starci-core-step-sequence"
                data-component="StepSequence"
                data-tier="composite"
                data-grammar-step-relation={relation}
                data-grammar-orientation={orientation}
                {...(isLoading ? { "data-loading": "true", ...(ownsBusy ? {} : { "aria-busy": true }) } : {})}
            >
                <ol className="starci-core-step-sequence-list" aria-label={label}>
                    {shown.map((item, index) => {
                        const isFocal = !isLoading && focalStepId !== undefined && item.id === focalStepId
                        const isCurrent = isNarrated && item.id === currentStepId
                        const isLast = index === shown.length - 1
                        const gap = relation === "chained" && !isLast && item.gap !== undefined && item.gap !== "" ? item.gap : undefined
                        return (
                            <Fragment key={item.id}>
                                <li
                                    className="starci-core-step-sequence-item"
                                    data-grammar-step-focal={isFocal ? "true" : undefined}
                                    data-grammar-step-current={isNarrated ? (isCurrent ? "true" : "false") : undefined}
                                    aria-current={isCurrent ? "step" : undefined}
                                >
                                    <div className="starci-core-step-sequence-head">
                                        <IconTile step={index + 1} tone={isFocal || isCurrent ? "accent" : "neutral"} isLoading={isLoading} />
                                        {item.avatar === undefined ? null : (
                                            <Avatar name={item.avatar.name} {...(item.avatar.src === undefined ? {} : { src: item.avatar.src })} {...(item.avatar.kind === undefined ? {} : { kind: item.avatar.kind })} size="md" isLoading={isLoading} />
                                        )}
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
                                {gap === undefined ? null : (
                                    <li className="starci-core-step-sequence-gap" data-grammar-step-gap="true">
                                        <span className="starci-core-step-sequence-gap-mark">
                                            <Icon source={HeroExclamationTriangle} usage="text" />
                                        </span>
                                        <span className="starci-core-step-sequence-gap-text">
                                            {isLoading ? <Skeleton shape="text" /> : gap}
                                        </span>
                                    </li>
                                )}
                            </Fragment>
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
