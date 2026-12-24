"use client"

import { useIsLoading, withRegionInert } from "../../regionScope.js"
import { SkeletonPlaceholder } from "../../leaf/Skeleton/index.js"
import { StepMark, type StepLeading } from "../../StepMark.js"
import { Accordion as HeroAccordion, type Key } from "@heroui/react"
import { HeroChevronDown } from "../../leaf/Icon/heroicons.js"
import { useId, useState, type ReactNode } from "react"
import { moveFocusBetweenPeers } from "../../navigationKeys.js"
import { NestedBlockScope } from "../../nestedBlockContext.js"
import type { NoChildren } from "../../tier.js"

export type AccordionItem = {
    readonly id: string
    readonly title: ReactNode
    readonly content: ReactNode
    /** A step mark at the start of the trigger row (a check, the current number, a warning triangle, a grey number); decorative, the words carry the state. */
    readonly leading?: StepLeading
    /**
     * Muted one-line text at the trailing end of the trigger row (truncated with an ellipsis), visible closed and open: a
     * count, a current value, a status. It is the trigger's accessible description (`aria-describedby`), not part of its name.
     */
    readonly summary?: ReactNode
    readonly isDisabled?: boolean
}

export type AccordionProps = NoChildren & {
    /** Names the group of sections for assistive technology. */
    readonly label: string
    readonly items: ReadonlyArray<AccordionItem>
    /**
     * `faq`: every title is the question a reader arrives with, so a closed row needs no `summary`. Every other accordion says its answer in each
     * closed row (LAYOUT-7, lint `fold-shape`).
     */
    readonly kind?: "faq"
    /** Controlled open sections. Omit for uncontrolled use with `defaultExpandedIds`. */
    readonly expandedIds?: ReadonlyArray<string>
    readonly defaultExpandedIds?: ReadonlyArray<string>
    readonly onExpandedChange?: (ids: ReadonlyArray<string>) => void
    /** Single-open (default) closes the previous section when another opens. */
    readonly allowsMultipleExpanded?: boolean
    readonly headingLevel?: 2 | 3 | 4 | 5 | 6
}

/*
 * Consumer hooks: `starci-core-generic-accordion-root`, `starci-core-generic-accordion-panel`,
 * `starci-core-generic-accordion-body` name HeroUI parts whose vendor paint Common leaves as it is.
 * No shipped sheet paints them; the Grammar name lets a consumer or family select those parts
 * without reaching for vendor class names.
 */

/**
 * A generic, unframed stack of disclosures (FAQ, setup steps, settings groups); a section of them is `Section` + `Accordion`, never a card.
 * Up/Down/Home/End move between section triggers; each section exposes
 * `data-grammar-disclosure-state`. Pass `allowsMultipleExpanded` for independent open/close sections.
 * Contract: group FOCUS-2 (peer keys), item STATE-7 (controlled open set), trigger FOCUS-1, indicator MOTION-2.
 */
const AccordionInner = ({
    label,
    items,
    kind,
    expandedIds,
    defaultExpandedIds = [],
    onExpandedChange,
    allowsMultipleExpanded = false,
    headingLevel = 3,
}: AccordionProps) => {
    const [uncontrolled, setUncontrolled] = useState<ReadonlyArray<string>>(defaultExpandedIds)
    const expanded = expandedIds ?? uncontrolled
    const expandedSet = new Set(expanded)
    const isLoading = useIsLoading(undefined)
    const idPrefix = useId()
    return (
        <div
            aria-label={label}
            className="starci-core-generic-accordion"
            data-component="Accordion"
            data-tier="branch"
            data-contract="FOCUS-2"
            data-grammar-accordion-kind={kind}
            onKeyDown={(event) => { moveFocusBetweenPeers(event, "[data-grammar-accordion-trigger]", "vertical") }}
            role="group"
        >
            <HeroAccordion
                allowsMultipleExpanded={allowsMultipleExpanded}
                className="starci-core-generic-accordion-root"
                expandedKeys={expandedSet}
                onExpandedChange={(keys: Set<Key>) => {
                    const next = [...keys].map(String)
                    if (expandedIds === undefined) setUncontrolled(next)
                    onExpandedChange?.(next)
                }}
            >
                {items.map((item) => {
                    const hasSummary = item.summary !== undefined && item.summary !== null && item.summary !== false && item.summary !== ""
                    const summaryId = `${idPrefix}-${item.id}-summary`
                    return (
                        <HeroAccordion.Item
                            key={item.id}
                            id={item.id}
                            className="starci-core-generic-accordion-item"
                            data-contract="STATE-7"
                            data-grammar-disclosure-state={expandedSet.has(item.id) ? "open" : "closed"}
                            {...(item.isDisabled === undefined ? {} : { isDisabled: item.isDisabled })}
                        >
                            <HeroAccordion.Heading className="starci-core-generic-accordion-heading" level={headingLevel}>
                                <HeroAccordion.Trigger className="starci-core-generic-accordion-trigger" data-contract="FOCUS-1" data-grammar-accordion-trigger="true" {...(hasSummary ? { "aria-describedby": summaryId } : {})}>
                                    {item.leading === undefined ? null : (
                                        <span className="starci-core-generic-accordion-leading">
                                            {isLoading
                                                ? <SkeletonPlaceholder shape="circle"><StepMark state={item.leading.state} position={item.leading.position} /></SkeletonPlaceholder>
                                                : <StepMark state={item.leading.state} position={item.leading.position} />}
                                        </span>
                                    )}
                                    <span className="starci-core-generic-accordion-title">{item.title}</span>
                                    {hasSummary ? (
                                        <span id={summaryId} aria-hidden="true" className="starci-core-generic-accordion-summary" data-grammar-disclosure-summary="true">
                                            {isLoading ? <SkeletonPlaceholder>{item.summary}</SkeletonPlaceholder> : item.summary}
                                        </span>
                                    ) : null}
                                    <HeroAccordion.Indicator className="starci-core-generic-accordion-indicator" data-contract="MOTION-2"><HeroChevronDown aria-hidden="true" /></HeroAccordion.Indicator>
                                </HeroAccordion.Trigger>
                            </HeroAccordion.Heading>
                            <HeroAccordion.Panel className="starci-core-generic-accordion-panel">
                                <HeroAccordion.Body className="starci-core-generic-accordion-body"><NestedBlockScope>{item.content}</NestedBlockScope></HeroAccordion.Body>
                            </HeroAccordion.Panel>
                        </HeroAccordion.Item>
                    )
                })}
            </HeroAccordion>
        </div>
    )
}

/**
 * A generic, unframed stack of disclosures (FAQ, setup steps, settings groups); a section of them is `Section` + `Accordion`, never a card.
 * Up/Down/Home/End move between section triggers; each section exposes
 * `data-grammar-disclosure-state`. Pass `allowsMultipleExpanded` for independent open/close sections.
 * Contract: group FOCUS-2 (peer keys), item STATE-7 (controlled open set), trigger FOCUS-1, indicator MOTION-2.
 */
export const Accordion = withRegionInert(AccordionInner)
