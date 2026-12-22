"use client"

import { withRegionInert } from "../../regionScope.js"
import { Breadcrumbs as HeroBreadcrumbs } from "@heroui/react"
import type { ReactNode } from "react"
import { Skeleton } from "../../leaf/Skeleton/index.js"
import type { NoChildren } from "../../tier.js"

export type BreadcrumbItem = {
    readonly id: string
    readonly label: string
    /** Ancestors carry a destination; the last item is the current page and needs none. */
    readonly href?: string
    readonly leading?: ReactNode
    /**
     * A data-driven crumb (usually the current page) whose label is not known yet (knowledge STATE-8): it draws a short
     * Skeleton text line in place of `label` and `leading`, `aria-hidden`, and carries no link. The other crumbs stay real.
     */
    readonly isLoading?: true
}

export type BreadcrumbsProps = NoChildren & {
    /** Names the trail landmark, e.g. "Breadcrumb". */
    readonly label: string
    readonly items: ReadonlyArray<BreadcrumbItem>
    /** Decorative separator; defaults to a slash at 12px in the muted tone. */
    readonly separator?: ReactNode
    /** Same-document navigation for router-owned trails. */
    readonly onAction?: (id: string) => void
}

/** The most characters (a separator counts as three) a trail holds before a phone folds it: about what one line of a 360px screen takes in the crumbs' 12px. */
const PHONE_TRAIL_CHARS = 48
const SEPARATOR_CHARS = 3

const isLongTrail = (items: ReadonlyArray<BreadcrumbItem>): boolean =>
    items.reduce((sum, item) => sum + item.label.length + SEPARATOR_CHARS, -SEPARATOR_CHARS) > PHONE_TRAIL_CHARS

/** What a phone does with a crumb: the parent is never cut; in a long trail the ancestor before it is drawn as an ellipsis and the ones before that are left out. */
const phoneCrumb = (index: number, count: number, isLong: boolean): "parent" | "folded" | "skipped" | undefined => {
    if (index === count - 2) return "parent"
    if (!isLong || index > count - 3) return undefined
    return index === count - 3 ? "folded" : "skipped"
}

/**
 * The hierarchical trail to the current page.
 *
 * The last item is the current page (`aria-current="page"`, not a link). At narrow widths the trail
 * keeps one line: on a phone a long trail folds every ancestor before the parent into "…", the parent stays whole and the current page is cut with an ellipsis.
 * Contract: nav LAYOUT-3 OVERFLOW-3 (owns its inline scroll), item ACTION-3 (link vs current), leading A11Y-2.
 */
const BreadcrumbsInner = ({ label, items, separator, onAction }: BreadcrumbsProps) => (
    <nav
        aria-label={label}
        className="starci-core-breadcrumbs"
        data-component="Breadcrumbs"
        data-contract="LAYOUT-3 OVERFLOW-3"
        data-tier="composite"
    >
        <HeroBreadcrumbs
            className="starci-core-breadcrumbs-list"
            separator={separator ?? "/"}
            {...(onAction === undefined ? {} : { onAction: (key: string | number) => onAction(String(key)) })}
        >
            {items.map((item, index) => {
                const isCurrent = index === items.length - 1
                const crumb = phoneCrumb(index, items.length, isLongTrail(items))
                return (
                    <HeroBreadcrumbs.Item
                        key={item.id}
                        id={item.id}
                        className="starci-core-breadcrumb"
                        data-contract="ACTION-3"
                        {...(item.href === undefined || isCurrent ? {} : { href: item.href })}
                    >
                        {item.isLoading === true ? (
                            // A function child skips the vendor's link: a nameless (aria-hidden) link is an axe aria-command-name violation.
                            () => (
                                <span className="starci-core-breadcrumb-label" data-grammar-breadcrumb="true" data-grammar-current={isCurrent ? "true" : "false"}>
                                    <span aria-hidden="true" className="starci-core-breadcrumb-skeleton" data-grammar-skeleton="true"><Skeleton shape="text" /></span>
                                </span>
                            )
                        ) : (
                            <span
                                className="starci-core-breadcrumb-label"
                                data-grammar-breadcrumb="true"
                                data-grammar-current={isCurrent ? "true" : "false"}
                                data-grammar-crumb={crumb}
                            >
                                {item.leading === undefined ? null : <span aria-hidden="true" className="starci-core-breadcrumb-leading" data-contract="A11Y-2">{item.leading}</span>}
                                {crumb === "folded" ? <span className="starci-core-breadcrumb-text">{item.label}</span> : item.label}
                            </span>
                        )}
                    </HeroBreadcrumbs.Item>
                )
            })}
        </HeroBreadcrumbs>
    </nav>
)

/**
 * The hierarchical trail to the current page.
 *
 * The last item is the current page (`aria-current="page"`, not a link). At narrow widths the trail
 * keeps one line: on a phone a long trail folds every ancestor before the parent into "…", the parent stays whole and the current page is cut with an ellipsis.
 * Contract: nav LAYOUT-3 OVERFLOW-3 (owns its inline scroll), item ACTION-3 (link vs current), leading A11Y-2.
 */
export const Breadcrumbs = withRegionInert(BreadcrumbsInner)
