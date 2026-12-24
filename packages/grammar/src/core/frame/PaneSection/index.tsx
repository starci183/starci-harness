"use client"

import { createElement, useEffect, type ReactNode } from "react"
import { VerticalScrollRegionPart } from "../VerticalScrollRegion/index.js"
import { PaneGrowContext, PaneHostContext, usePageChrome, usePaneContext, usePaneHeadRow, usePaneHost } from "../../paneContext.js"
import { ErrorView, type ErrorData } from "../../loadingState.js"
import { LoadingScope, useIsLoading } from "../../regionScope.js"
import { useStanding } from "../../standingContext.js"

export type PaneSectionProps = {
    readonly children: ReactNode
    /** Takes the remaining block size of the pane (min-height 0). */
    readonly grow?: boolean
    /** Its own vertical scroll owner (OVERFLOW-4/5) with the inset inside the scroller. Implies grow. */
    readonly scroll?: {
        readonly label: string
        /** @deprecated Since 0.64.18 (full white) the band paints no ground in either value; kept so no app breaks. Drop it. */
        readonly tone?: "surface" | "background"
        /**
         * Where the content stands when it is shorter than the band. `start` (default): at the top. `end`: at the foot. `center`: in the middle of the free space
         * (an empty state's greeting). The content is at least as tall as the band and scrolls once it is taller; nothing above the first line is ever unreachable.
         */
        readonly align?: "start" | "center" | "end"
    }
    /** Head band centred in a shared grid row. Default `start`. */
    readonly align?: "start" | "center"
    /** `inline`: the one horizontal scroller in it reaches both pane edges and takes the inset as scroll padding. */
    readonly bleed?: "inline"
    /**
     * Gap between its own children. Default `inline` (`row` before 0.27): the bands of a pane stand a row step apart, so a band's
     * children stand one step closer (the proximity law). `row` and `section` are for a band alone in its pane.
     */
    readonly gap?: "inline" | "row" | "section"
    readonly as?: "div" | "header" | "footer"
    /** `start`: a hairline on the block-start edge, for a pinned decision bar or footer that the content above must not run into. */
    readonly rule?: "start"
    /**
     * The first read of this band has no data yet (knowledge STATE-8). The band is `aria-busy` and tells every Grammar component
     * inside it (`Section`, `SurfaceCard`, `ListBox`, `Timeline`, `DataTable`, `MessageBubble`) to draw its loading structure, so
     * one flag covers the band. A refresh that has data is not loading.
     */
    readonly isLoading?: boolean
    /** The read failed: this takes the place of the band's content. Loading comes first, then error. */
    readonly error?: ErrorData
}

/**
 * One band of a Pane: it pads inline by the pane's inset, the sections of a pane stack with the row gap between them,
 * the first takes the pane's block-start inset and the last its block-end inset. With `scroll` the band is its own
 * full-bleed scroll owner and the inset sits on its content, so the scrollbar stays on the pane edge. A section outside
 * a Pane throws `PANE_SECTION_OUTSIDE_PANE`.
 */
export const PaneSection = ({ children: content, grow = false, scroll, align = "start", bleed, gap = "inline", as = "div", rule, isLoading: ownLoading, error }: PaneSectionProps) => {
    const pane = usePaneContext()
    const paneHost = usePaneHost()
    const headRow = usePaneHeadRow()
    const pageChrome = usePageChrome()
    const { isInPane } = useStanding()
    const isLoading = useIsLoading(ownLoading)
    const childHost = paneHost === "pane-head-slot-filter" ? "pane-head-slot-filter" : "pane-section"
    const body = !isLoading && error !== undefined ? <ErrorView error={error} /> : <LoadingScope isLoading={isLoading}>{content}</LoadingScope>
    const children = (
        <PaneGrowContext.Provider value={grow || scroll !== undefined}>
            <PaneHostContext.Provider value={childHost}>{body}</PaneHostContext.Provider>
        </PaneGrowContext.Provider>
    )
    useEffect(() => pane?.register(), [pane])
    if (pane === undefined) throw new Error("PANE_SECTION_OUTSIDE_PANE")
    const selfHost = paneHost === "pane-head-slot" || paneHost === "pane-head-slot-tabs" || paneHost === "pane-head-slot-filter" || paneHost === "pane-footer" ? paneHost : undefined
    const shared = {
        "data-component": "PaneSection",
        ...(isInPane === true ? { "data-grammar-in-pane": "true" } : {}),
        ...(pageChrome?.chrome === "panes" ? { "data-grammar-in-panes-page": "true" } : {}),
        "data-tier": "frame",
        "data-grammar-pane-head": headRow === "row" || headRow === "lone" ? headRow : undefined,
        "data-grammar-pane-host": selfHost,
        "data-grammar-pane-section-align": align,
        "data-grammar-pane-section-gap": gap,
        "data-grammar-pane-section-bleed": bleed,
        "data-grammar-pane-section-rule": rule,
        "data-grammar-pane-section-grow": grow || scroll !== undefined ? "true" : undefined,
        "aria-busy": isLoading ? true : undefined,
        "data-grammar-loading-region": isLoading ? "true" : undefined,
    }
    const contract = gap === "row" ? "PADDING-4 GAP-3" : gap === "section" ? "PADDING-4 GAP-4" : "PADDING-4 GAP-2"
    if (scroll === undefined) {
        return createElement(as, { ...shared, className: "starci-core-pane-section", "data-contract": contract }, children)
    }
    return (
        <VerticalScrollRegionPart
            {...shared}
            aria-label={scroll.label}
            className="starci-core-pane-section"
            data-grammar-pane-section-scroll="true"
            {...(scroll.align === undefined || scroll.align === "start" ? {} : { "data-grammar-pane-section-scroll-align": scroll.align })}
            isScrollable
        >
            {createElement(as, { className: "starci-core-pane-section-content", "data-contract": contract }, children)}
        </VerticalScrollRegionPart>
    )
}
