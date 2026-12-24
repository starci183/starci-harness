"use client"

import { useIsLoading, withRegionInert } from "../../regionScope.js"
import { SkeletonPlaceholder } from "../../leaf/Skeleton/index.js"
import { StepMark, type StepLeading } from "../../StepMark.js"
import { Disclosure as HeroDisclosure } from "@heroui/react"
import { HeroChevronDown } from "../../leaf/Icon/heroicons.js"
import { useId, useState, type ReactNode } from "react"
import { DisclosureGroupStateContext } from "react-aria-components"
import { NestedBlockScope } from "../../nestedBlockContext.js"
import type { NoChildren } from "../../tier.js"

export type DisclosureProps = NoChildren & {
    /** The always-visible trigger text. */
    readonly title: ReactNode
    /** What the section shows when open. */
    readonly body: ReactNode
    /** A step mark at the start of the trigger row (a check, the current number, a warning triangle, a grey number); decorative, the words carry the state. */
    readonly leading?: StepLeading
    /**
     * Muted text at the trailing end of the trigger row, on its own line under the title when both do not fit (never cut on a `row`), visible closed and open: a
     * count, a current value, a status. It is the trigger's accessible DESCRIPTION (`aria-describedby`), not part of its name.
     */
    readonly summary?: ReactNode
    /** Controlled expansion. Omit for uncontrolled use with `defaultExpanded`. */
    readonly isExpanded?: boolean
    readonly defaultExpanded?: boolean
    readonly onExpandedChange?: (isExpanded: boolean) => void
    readonly isDisabled?: boolean
    /** Heading level of the trigger's heading element. */
    readonly headingLevel?: 2 | 3 | 4 | 5 | 6
    /**
     * What the trigger is. `row` (default) is the full-size row of a list or a card. `quiet` is a small muted line (the secondary text colour), its caret 1em of its words, with the
     * chevron after the words and the content folded under it (an optional note or technical detail reveal such as "Evidence (2)" or "Chi tiết kỹ thuật" that a reader may skip).
     */
    readonly kind?: "row" | "quiet"
}

/*
 * Consumer hooks: `starci-core-disclosure-panel`, `starci-core-disclosure-body` name HeroUI parts
 * whose vendor paint Common leaves as it is. No shipped sheet paints them; the Grammar name lets a
 * consumer or family select those parts without reaching for vendor class names.
 */

/**
 * One show/hide section (the generic, unframed disclosure; a stack of them is `Accordion`, never a card).
 * The trigger is a real button inside a heading with `aria-expanded`/`aria-controls`;
 * `data-grammar-disclosure-state` mirrors the open state for the stylesheet.
 * Contract: root STATE-7 (controlled expansion), trigger FOCUS-1, indicator MOTION-2.
 */
const DisclosureInner = ({
    title,
    body,
    summary,
    leading,
    isExpanded,
    defaultExpanded = false,
    onExpandedChange,
    isDisabled = false,
    headingLevel = 3,
    kind = "row",
}: DisclosureProps) => {
    /*
     * THE DISCLOSURE CARET: one caret, one side. It is HeroUI's, at the END of the head after the words and the summary, pointing
     * down while closed and turned up (-180) when open (one glyph, never swapped), the same as an `Accordion`'s. The whole row (label and caret) is the press target.
     */
    const indicator = <HeroDisclosure.Indicator className="starci-core-disclosure-indicator" data-contract="MOTION-2"><HeroChevronDown aria-hidden="true" /></HeroDisclosure.Indicator>
    const [uncontrolled, setUncontrolled] = useState(defaultExpanded)
    const expanded = isExpanded ?? uncontrolled
    const summaryId = useId()
    // A loading region keeps the title real and draws the data parts (the step mark, the end summary) as the geometry of the ready ones.
    const isLoading = useIsLoading(undefined)
    const hasSummary = summary !== undefined && summary !== null && summary !== false && summary !== ""
    return (
        /*
         * A DISCLOSURE STANDS ALONE (the run timeline folded at zero height inside a case): react-aria's `Disclosure` takes its
         * open state from the nearest `DisclosureGroup` (an `Accordion`) by its own id, so a Disclosure in an Accordion item's panel was held shut by
         * the group whatever `isExpanded` said (its panel kept `hidden` at zero height, and pressing it toggled the group's keys). A null group
         * state here cuts that link: this Disclosure is its own, and the Accordion above it is none of its business.
         */
        <DisclosureGroupStateContext.Provider value={null}>
            <HeroDisclosure
                className="starci-core-disclosure"
                data-component="Disclosure"
                data-tier="branch"
                data-contract="STATE-7"
                data-grammar-disclosure-state={expanded ? "open" : "closed"}
                data-grammar-disclosure-kind={kind}
                data-grammar-disclosure-chevron="end"
                isDisabled={isDisabled}
                isExpanded={expanded}
                onExpandedChange={(next: boolean) => {
                    if (isExpanded === undefined) setUncontrolled(next)
                    onExpandedChange?.(next)
                }}
            >
                <HeroDisclosure.Heading className="starci-core-disclosure-heading" level={headingLevel}>
                    <HeroDisclosure.Trigger className="starci-core-disclosure-trigger" data-contract="FOCUS-1" data-grammar-disclosure-trigger="true" {...(hasSummary ? { "aria-describedby": summaryId } : {})}>
                        {leading === undefined ? null : isLoading
                            ? <SkeletonPlaceholder shape="circle"><StepMark state={leading.state} position={leading.position} /></SkeletonPlaceholder>
                            : <StepMark state={leading.state} position={leading.position} />}
                        <span className="starci-core-disclosure-title">{title}</span>
                        {hasSummary ? <span id={summaryId} aria-hidden="true" className="starci-core-disclosure-summary" data-grammar-disclosure-summary="true">{isLoading ? <SkeletonPlaceholder>{summary}</SkeletonPlaceholder> : summary}</span> : null}
                        {indicator}
                    </HeroDisclosure.Trigger>
                </HeroDisclosure.Heading>
                <HeroDisclosure.Content className="starci-core-disclosure-panel" data-grammar-disclosure-panel="true">
                    <HeroDisclosure.Body className="starci-core-disclosure-body"><NestedBlockScope>{body}</NestedBlockScope></HeroDisclosure.Body>
                </HeroDisclosure.Content>
            </HeroDisclosure>
        </DisclosureGroupStateContext.Provider>
    )
}

/**
 * One show/hide section (the generic, unframed disclosure; a stack of them is `Accordion`, never a card).
 * The trigger is a real button inside a heading with `aria-expanded`/`aria-controls`;
 * `data-grammar-disclosure-state` mirrors the open state for the stylesheet.
 * Contract: root STATE-7 (controlled expansion), trigger FOCUS-1, indicator MOTION-2.
 */
export const Disclosure = withRegionInert(DisclosureInner)
