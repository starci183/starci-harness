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

/**
 * The hierarchical trail to the current page.
 *
 * The last item is the current page (`aria-current="page"`, not a link). At narrow widths the trail
 * keeps one line, and long labels truncate (on a phone the middle ancestors fold into "…").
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
                // The run between the first crumb and the parent: a phone draws its first crumb as an ellipsis and leaves the others out.
                const crumb = index === 0 || index >= items.length - 2 ? undefined : index === 1 ? "folded" : "skipped"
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
 * keeps one line, and long labels truncate (on a phone the middle ancestors fold into "…").
 * Contract: nav LAYOUT-3 OVERFLOW-3 (owns its inline scroll), item ACTION-3 (link vs current), leading A11Y-2.
 */
export const Breadcrumbs = withRegionInert(BreadcrumbsInner)
