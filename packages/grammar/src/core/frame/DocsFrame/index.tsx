"use client"

import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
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

/** From this width of the frame (rem) the rails stand beside the article (`components-docs-frame.css`). */
const BESIDE_FROM = 64

/**
 * Use when a long article scrolls once beside a tree of the other pages; not when each column scrolls alone: `PaneGrid`.
 *
 * FRAME - `DocsFrame`: a documentation reading frame that arranges a main article beside an optional leading
 * contents rail and an optional trailing on-this-page aside, collapsing side rails into single-column reading
 * order on narrow viewports. The navigation says where it stands (`data-grammar-docs-place`): beside the article it is a
 * rail and its list is flat, stacked over the article its list is a page's list, with the surface one has.
 *
 * The track geometry follows purely from which content rails are present (`both`, `navigation`, `aside`, `none`):
 * no caller passes column widths, breakpoints or sticky flags.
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

    const frameRef = useRef<HTMLDivElement>(null)
    const [isBeside, setBeside] = useState(false)
    useLayoutEffect(() => {
        const frame = frameRef.current
        if (frame === null || typeof ResizeObserver === "undefined") return undefined
        const measure = () => setBeside(frame.clientWidth >= BESIDE_FROM * Number.parseFloat(getComputedStyle(document.documentElement).fontSize))
        const observer = new ResizeObserver(measure)
        observer.observe(frame)
        measure()
        return () => observer.disconnect()
    }, [])

    return (
        <div
            ref={frameRef}
            className="starci-core-docs-frame"
            data-component="DocsFrame"
            data-tier="frame"
            data-grammar-docs-rails={rails}
            {...(label === undefined ? {} : { role: "region", "aria-label": label })}
        >
            <div className="starci-core-docs-frame-grid">
                {hasNavigation ? (
                    <nav className="starci-core-docs-frame-navigation" data-grammar-docs-place={isBeside ? "beside" : "stacked"} aria-label={navigationLabel}>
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
