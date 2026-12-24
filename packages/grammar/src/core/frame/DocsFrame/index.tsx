"use client"

import type { ReactNode } from "react"
import { PaneHostContext } from "../../paneContext.js"

export type DocsFrameProps = {
    /** The primary reading article. */
    readonly children: ReactNode
    /** Optional leading navigation rail (documentation tree or section contents). */
    readonly navigation?: ReactNode
    /** Accessible name for the leading navigation landmark (defaults to `"Contents"`). */
    readonly navigationLabel?: string
    /** Optional trailing aside rail ("On this page" outline or related links). */
    readonly aside?: ReactNode
    /** Accessible name for the trailing aside landmark (defaults to `"On this page"`). */
    readonly asideLabel?: string
    /** Optional accessible name for the outer documentation region. */
    readonly label?: string
}

/**
 * FRAME - `DocsFrame`: a documentation reading frame that arranges a main article beside an optional leading
 * contents rail and an optional trailing on-this-page aside, collapsing side rails into single-column reading
 * order on narrow viewports.
 *
 * The track geometry follows purely from which content rails are present (`both`, `navigation`, `aside`, `none`):
 * no caller passes column widths, breakpoints or sticky flags.
 * Contract: LAYOUT-2, GAP-4, RESPONSIVE-1, A11Y-2.
 */
export const DocsFrame = ({
    children,
    navigation,
    navigationLabel = "Contents",
    aside,
    asideLabel = "On this page",
    label,
}: DocsFrameProps) => {
    const hasNavigation = navigation !== undefined
    const hasAside = aside !== undefined
    const rails = hasNavigation && hasAside ? "both" : hasNavigation ? "navigation" : hasAside ? "aside" : "none"

    return (
        <div
            className="starci-core-docs-frame"
            data-component="DocsFrame"
            data-tier="frame"
            data-grammar-docs-rails={rails}
            data-contract="LAYOUT-2 GAP-4 RESPONSIVE-1 A11Y-2"
            {...(label === undefined ? {} : { role: "region", "aria-label": label })}
        >
            <div className="starci-core-docs-frame-grid">
                {hasNavigation ? (
                    <nav className="starci-core-docs-frame-navigation" aria-label={navigationLabel}>
                        {navigation}
                    </nav>
                ) : null}
                <div className="starci-core-docs-frame-article">{children}</div>
                {hasAside ? (
                    <aside className="starci-core-docs-frame-aside" aria-label={asideLabel}>
                        <PaneHostContext.Provider value="docs-aside">{aside}</PaneHostContext.Provider>
                    </aside>
                ) : null}
            </div>
        </div>
    )
}
