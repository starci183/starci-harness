"use client"

import { createContext, useContext } from "react"

/** What a Pane gives its descendants: `content` publishes the Grammar pane inset to its PaneSections, `flush` publishes none. */
export type PaneInset = "content" | "flush"

export type PaneContextValue = {
    readonly area: string
    readonly inset: PaneInset
    /** A PaneSection or nested PaneGrid announces itself on mount; the returned function withdraws it. */
    readonly register: () => () => void
}

/** The areas a page is read in; every other one stands beside them. */
export const READ_PANES: ReadonlySet<string> = new Set(["main", "room", "thread", "chat"])

/** Internal to the frame tier: not exported from the public entries. */
export const PaneContext = createContext<PaneContextValue | undefined>(undefined)

/**
 * What a PaneGrid gives a PaneHeader that opens one of its drawer panes (`trigger="head"`): the grid owns the open state, so the
 * page holds none. Internal to the frame and composite tiers: not exported from the public entries.
 */
export type PaneOpenerValue = {
    /** Whether `area` is a pane with `collapse="drawer" trigger="head"`. */
    readonly has: (area: string) => boolean
    readonly open: (area: string) => void
    /** The CSS display the opener takes at each breakpoint: shown where the pane's area is not arranged. */
    readonly displays: (area: string) => Readonly<Record<"base" | "medium" | "wide", "inline-flex" | "none">>
}

export const PaneOpenerContext = createContext<PaneOpenerValue | undefined>(undefined)

export const usePaneContext = (): PaneContextValue | undefined => useContext(PaneContext)

/** Where a child sits in the pane, section, table or overlay hierarchy; children read this to own their own look (Law 7). */
export type PaneHostKind =
    | "pane-head-row"
    | "pane-head-lone"
    | "pane-head-slot"
    | "pane-head-slot-tabs"
    | "pane-head-slot-filter"
    | "pane-section"
    | "pane-footer"
    | "pane-header"
    | "section"
    | "section-filter"
    | "primary-rail"
    | "docs-aside"
    | "side-panel"
    | "drawer"
    | "table-footer"
    | "command-palette"

/** Internal to Grammar tiers: parents publish host role, children self-stamp and style themselves in their own section. */
export const PaneHostContext = createContext<PaneHostKind | null>(null)

export const usePaneHost = (): PaneHostKind | null => useContext(PaneHostContext)

/** Whether the band around is a growing one (`PaneSection grow` or `scroll`): a failed read straight in it takes the pane, so it is the centred notice, not the soft band. */
export const PaneGrowContext = createContext(false)

/** True inside a PaneSection: a PaneGrid there is reported (a grid stands in a `Pane`, never in a band). */
export const InPaneSectionContext = createContext(false)

/** Whether the part stands straight in a growing band of a pane. */
export const useInGrowingBand = (): boolean => useContext(PaneGrowContext) && usePaneHost() === "pane-section"

/** Computed shared head-row mode of the outermost PaneGrid (`row`, `lone`, or `none`), read by PaneSections. */
export type PaneHeadRowMode = "row" | "lone" | "none"

export const PaneHeadRowContext = createContext<PaneHeadRowMode | null>(null)

export const usePaneHeadRow = (): PaneHeadRowMode | null => useContext(PaneHeadRowContext)

/** Page chrome and layout published by `Page` so `PaneGrid` and `PaneSection` own their workspace/panes styles (Law 7). */
export type PageChromeInfo = { readonly chrome: string; readonly layout: string }

export const PageChromeContext = createContext<PageChromeInfo | null>(null)

export const PageChromeScope = ({
    chrome,
    layout,
    children,
}: PageChromeInfo & { readonly children: import("react").ReactNode }) => (
    <PageChromeContext.Provider value={{ chrome, layout }}>{children}</PageChromeContext.Provider>
)

export const usePageChrome = (): PageChromeInfo | null => useContext(PageChromeContext)
