"use client"

import type { ReactNode } from "react"
import { PaneHostContext } from "../../paneContext.js"

export type PrimaryRailLayoutProps = {
    readonly primary: ReactNode
    readonly rail?: ReactNode
    /** Accessible name for the rail column; when provided, renders the rail as an `<aside aria-label>` landmark. */
    readonly railLabel?: string
    readonly railWidth?: "compact" | "standard" | "medium" | "wide"
    readonly align?: "start" | "stretch"
    /**
     * Reading order once the container collapses to one column. `primary-first` keeps the dominant
     * content on top; `rail-first` lifts the rail above it, for a filter or summary a reader needs
     * before the content itself. Shipped in the container query, so no consumer reorders by hand.
     */
    readonly collapsedOrder?: "primary-first" | "rail-first"
    /**
     * Which side the rail takes in the two-column composition: `trailing` (default, after the content) or `leading`
     * (before it, e.g. a module switcher or a filter list). Reading order collapses by `collapsedOrder` either way.
     */
    readonly railPosition?: "leading" | "trailing"
    /**
     * Whether the rail stays pinned in view while the primary column scrolls (when laid out side by side;
     * flows normally when stacked in one column). Uses the Grammar rail sticky offset token.
     */
    readonly isRailSticky?: boolean
}

/**
 * Use when one main content has one subordinate rail; not when an app can name it with `Grid kind="main-rail"`.
 *
 * Dominant product content plus one subordinate rail. The composition changes
 * to a single reading flow when the owning container becomes constrained.
 */
export const PrimaryRailLayout = ({
    primary,
    rail,
    railLabel,
    railWidth = "standard",
    align = "start",
    collapsedOrder = "primary-first",
    railPosition = "trailing",
    isRailSticky = false,
}: PrimaryRailLayoutProps) => (
    <div className="starci-core-primary-rail-container" data-component="PrimaryRailLayout" data-tier="frame">
        <div
            className="starci-core-primary-rail-layout"
            data-grammar-layout-align={align}
            data-grammar-layout-collapsed-order={collapsedOrder}
            data-grammar-layout-rail={rail === undefined ? "absent" : "present"}
            data-grammar-layout-rail-width={railWidth}
            data-grammar-layout-rail-position={railPosition}
            {...(isRailSticky && rail !== undefined ? { "data-grammar-layout-rail-sticky": "true" } : {})}
        >
            <div className="starci-core-primary-region" data-grammar-primary-region="true">{primary}</div>
            {rail === undefined ? null : railLabel !== undefined ? (
                <aside aria-label={railLabel} className="starci-core-rail-region" data-grammar-rail-region="true">
                    <PaneHostContext.Provider value="primary-rail">{rail}</PaneHostContext.Provider>
                </aside>
            ) : (
                <div className="starci-core-rail-region" data-grammar-rail-region="true">
                    <PaneHostContext.Provider value="primary-rail">{rail}</PaneHostContext.Provider>
                </div>
            )}
        </div>
    </div>
)
