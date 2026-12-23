"use client"

import type { ReactNode } from "react"
import { Tabs, type SecondaryTabsProps } from "../../branch/Tabs/index.js"
import { Breadcrumbs, type BreadcrumbItem } from "../../composite/Breadcrumbs/index.js"
import { HeaderMetaHost } from "../../headerMetaContext.js"
import { usePageChrome } from "../../pageChromeContext.js"
import { PageToolbar, toolbarOfRow, type PageToolbarProps, type TabRows } from "../PageToolbar/index.js"
import { TabsLineHost } from "../../zoneContext.js"
import { PageContainerPart, type PageContainerProps } from "../PageContainer/index.js"
import { SkeletonPlaceholder } from "../../leaf/Skeleton/index.js"
import { useCommandUnderFacts } from "./useCommandUnderFacts.js"

/** The trail above the page heading: the `Breadcrumbs` the header draws in its first row. */
export type PageHeaderBreadcrumbs = {
    /** Names the trail landmark, e.g. "Breadcrumb". */
    readonly label: string
    readonly items: ReadonlyArray<BreadcrumbItem>
    /** Same-document navigation for router-owned trails. */
    readonly onAction?: (id: string) => void
}

/**
 * One row of page tabs written as an object, the shape before the tuple (owner 2026-12-02): it is row 1, exactly `[tabs]`. Kept so every app that
 * passes `tabs: { label, items, ... }` keeps working; new code writes the tuple.
 */
export type PageHeaderTabs = Omit<SecondaryTabsProps, "appearance" | "inset">

/**
 * The header's tab rows (owner 2026-12-02): `tabs` is a tuple, `[views]` or `[views, filter]`, and a third row is a type error. Row 1 switches the whole
 * page and stands flush on the header's line; row 2 narrows the view row 1 shows, as compact filter tabs on the toolbar tier (its `lead`, its `end`
 * controls, its chips and "Xoá lọc", its phone sheet). The header draws both, so they stick together, share the inset and close on ONE hairline; the
 * active view only supplies row 2's data. `toolbar` is the same tier for filters that are not tabs, only when there is no row 2.
 *
 * A page that shares the header but is none of its tabs (a profile page under a section's header, a detail page) gives row 1 `selectedKey: null`
 * (0.64.67): the strip stays and works, no tab is selected (no underline, no `aria-selected`), and the page body is no tab's panel.
 */
type PageHeaderTabRows =
    | { readonly tabs?: undefined; readonly subTabs?: never; readonly toolbar?: ReactNode }
    | {
        readonly tabs: PageHeaderTabs | TabRows
        /**
         * @deprecated Write row 2 of the tuple: `tabs: [views, { kind: "filter", ... }]`. Drawn exactly as `tabs[1]` (compact, on the toolbar tier); never
         * beside a tuple's own row 2 (a development error).
         */
        readonly subTabs?: PageHeaderTabs
        /** Filters that are not tabs, on the toolbar tier; only when there is no row 2 (a development error beside one). */
        readonly toolbar?: ReactNode
    }

/** The two rows the header draws, from the tuple, the one-row object or the deprecated `subTabs`. */
export const headerTabRows = (tabs: PageHeaderTabs | TabRows | undefined, subTabs: PageHeaderTabs | undefined): { readonly views: PageHeaderTabs | undefined; readonly filter: PageToolbarProps | undefined } => {
    if (tabs === undefined) return { views: undefined, filter: undefined }
    if (!isTabTuple(tabs)) return { views: tabs, filter: subTabs === undefined ? undefined : { label: subTabs.label, tabs: subTabs } }
    const [views, filter] = tabs
    if (filter !== undefined && subTabs !== undefined && process.env.NODE_ENV !== "production") throw new Error("PAGE_HEADER_TWO_ROW_2: `subTabs` is the deprecated spelling of `tabs[1]`; give row 2 once.")
    return { views, filter: filter !== undefined ? toolbarOfRow(filter) : subTabs === undefined ? undefined : { label: subTabs.label, tabs: subTabs } }
}

/** Whether `tabs` is the tuple (an array) rather than the one-row object. */
export const isTabTuple = (tabs: PageHeaderTabs | TabRows): tabs is TabRows => Array.isArray(tabs)

export type PageHeaderProps = PageHeaderTabRows & {
    /** The page heading, the document's one `h1` (FONT-4). */
    readonly title: ReactNode
    /** Optional short topic/category pill kicker above the page heading, led by the brand accent dot (Q04=B). */
    readonly eyebrow?: string
    /** `id` of the `h1`, for a region `aria-labelledby` that names the page by its heading. */
    readonly titleId?: string
    /** `title` draws the page title at the middle 24px step (a lobby or first-run head); the default is the standard page title. */
    readonly titleScale?: "standard" | "title"
    /**
     * The trail above the heading, or `"root"`: the page is the root of its console (a module's home, the dashboard), so it has no
     * trail by design. An app console page states one of the two (lint `page-breadcrumbs`); `"root"` draws nothing.
     */
    readonly breadcrumbs?: PageHeaderBreadcrumbs | "root"
    /** The one supporting line under the heading (FONT-2, muted). */
    readonly description?: ReactNode
    /** A short summary line of facts about the page's subject (FONT-1, muted), e.g. "Acme Pay · Globex Bank · ****6789". */
    readonly meta?: ReactNode
    /** Status chips beside the heading (`Badge`, `StatusDot`): settled facts about the page's subject. */
    readonly status?: ReactNode
    /** The subject's identity mark left of the heading: an `Avatar`, an `IconTile` or a provider mark. */
    readonly mark?: ReactNode
    /** The page's commands, at the end of the heading row; at phone width they wrap under the heading. */
    readonly actions?: ReactNode
    /** The measure of the page content below, so the header's content edges align with it. Default `product`. */
    readonly measure?: PageContainerProps["measure"]
    /**
     * Draw the header as inert geometry while the subject is unresolved (STATE-8). Skeleton parity: `title`,
     * `description`, `meta`, `status`, `mark` and `actions` keep their slots and are laid out unseen as measured
     * placeholders under a shimmer, so the loading band has the ready band's box. The breadcrumbs and the tabs stay real
     * (a crumb whose label is unknown takes its own `isLoading`); the root is `aria-busy`.
     */
    readonly isLoading?: boolean
    /** The panel the page's tab rows control when they name none (the page body): `Page` passes it; an app never does. */
    readonly panelId?: string
}

/** One slot, real or as its measured placeholder. */
const slot = (content: ReactNode, isLoading: boolean, shape: "text" | "block" = "text") =>
    isLoading ? <SkeletonPlaceholder shape={shape}>{content}</SkeletonPlaceholder> : content

/**
 * The page header band: the trail, the page heading with its mark, status and summary, the page's commands, the level-1 page tabs and the toolbar
 * tier, on a surface band across the primary region.
 *
 * THE BAND IS FIXED, THE BODY SCROLLS (owner 2026-12-02). The band is sticky under the app bar on the solid surface; everything in it (trail, title,
 * description, actions, tabs, toolbar) stays while the page body scrolls under it. Its rhythm is the header's own: 16 above the trail, 12 from the
 * description to the tabs, the tabs flush on the line (0), 8 to the toolbar and 8 under it. The lines:
 * - row 1 alone: the band's bottom border IS the tab baseline, one line edge to edge of the region (the strip is hosted and draws none; the tab
 *   text keeps the content edge), always drawn;
 * - row 2 or a `toolbar`: row 1 stands on the tab row's own full-width edge; the toolbar tier follows, its compact tabs drawing no line of their
 *   own, and the band's bottom edge under it is its ONE closing hairline, always drawn;
 * - no tabs and no toolbar: the band's bottom border is the divider between the header and the content, always drawn, edge to edge of the
 *   region (owner 2026-12-11).
 *
 * The band's content sits in a `PageContainer` of the page's measure, so its edges are the content's edges by construction. Place the header first in
 * the primary region, outside the page's `PageContainer`; it is a plain `div`, never `<header>`, because the page banner belongs to the app bar.
 */
export const PageHeader = ({
    title,
    eyebrow,
    titleId,
    titleScale = "standard",
    breadcrumbs,
    description,
    meta,
    status,
    mark,
    actions,
    tabs,
    subTabs,
    toolbar,
    measure = "product",
    isLoading = false,
    panelId,
}: PageHeaderProps) => {
    // Row 1 and row 2 from the tuple, the one-row object or `subTabs`; the page body is their panel unless a row names its own.
    const rows = headerTabRows(tabs, subTabs)
    const withPanel = <Row extends { readonly panelId?: SecondaryTabsProps["panelId"] }>(row: Row): Row => panelId === undefined || row.panelId !== undefined ? row : { ...row, panelId }
    const views = rows.views === undefined ? undefined : withPanel(rows.views)
    const filterTabs = rows.filter?.tabs
    const filterRow = rows.filter === undefined ? undefined : { ...rows.filter, ...(filterTabs === undefined ? {} : { tabs: withPanel(filterTabs) }) }
    if (rows.filter !== undefined && toolbar !== undefined && process.env.NODE_ENV !== "production") throw new Error("PAGE_HEADER_TOOLBAR_BESIDE_ROW_2: `toolbar` is the tier for filters that are not tabs; with a row 2, its `end` holds them.")
    const hasTier = filterRow !== undefined || toolbar !== undefined
    const pageChrome = usePageChrome()
    const rowRef = useCommandUnderFacts(actions !== undefined)
    const isDocumentPlain = pageChrome === "document" && views === undefined && !hasTier
    const pageTabs = views === undefined ? null : <div className="starci-core-page-header-tabs"><TabsLineHost><Tabs {...views} inset="none" /></TabsLineHost></div>
    return (
        <div
            className="starci-core-page-header"
            data-component="PageHeader"
            data-tier="frame"
            data-contract={isLoading ? "MARGIN-5 STATE-8" : "MARGIN-5"}
            data-grammar-page-header="true"
            data-grammar-page-header-tabs={views === undefined ? "false" : "true"}
            data-grammar-page-header-toolbar={hasTier ? "true" : "false"}
            {...(isDocumentPlain ? { "data-grammar-page-header-chrome": "document" } : {})}
            {...(breadcrumbs === "root" ? { "data-grammar-page-root": "true" } : {})}
            {...(isLoading ? { "data-grammar-skeleton": "true", "data-loading": "true", "aria-busy": true } : {})}
        >
            <PageContainerPart className="starci-core-page-header-body" data-contract="GAP-3 PADDING-5" measure={measure}>
                {breadcrumbs === undefined || breadcrumbs === "root" ? null : (
                    <Breadcrumbs
                        label={breadcrumbs.label}
                        items={breadcrumbs.items}
                        {...(breadcrumbs.onAction === undefined ? {} : { onAction: breadcrumbs.onAction })}
                    />
                )}
                <div ref={rowRef} className="starci-core-page-header-row" data-contract="GAP-5">
                    <div className="starci-core-page-header-lead" data-contract="GAP-3">
                        {mark === undefined ? null : <div className="starci-core-page-header-mark" aria-hidden={isLoading || undefined}>{slot(mark, isLoading, "block")}</div>}
                        <div className="starci-core-page-header-copy" data-contract="GAP-1">
                            {eyebrow === undefined ? null : (
                                <div className="starci-core-page-header-eyebrow" data-grammar-page-header-eyebrow="true" aria-hidden={isLoading || undefined}>
                                    {slot(
                                        <span className="starci-core-page-header-eyebrow-pill">
                                            <span className="starci-core-page-header-eyebrow-dot" aria-hidden="true" />
                                            <span className="starci-core-page-header-eyebrow-label">{eyebrow}</span>
                                        </span>,
                                        isLoading,
                                        "block",
                                    )}
                                </div>
                            )}
                            <div className="starci-core-page-header-title-line" data-contract="GAP-2">
                                <h1
                                    className="starci-core-section-title starci-core-page-header-title"
                                    data-contract="FONT-4 MARGIN-0"
                                    {...(titleScale === "title" ? { "data-grammar-title-scale": "title" } : {})}
                                    {...(titleId === undefined ? {} : { id: titleId })}
                                    {...(isLoading ? { "aria-hidden": true } : {})}
                                >
                                    {slot(title, isLoading)}
                                </h1>
                                {status === undefined ? null : <div className="starci-core-page-header-status" data-contract="GAP-2" aria-hidden={isLoading || undefined}>{slot(status, isLoading)}</div>}
                            </div>
                            {/* The description is the line under the heading, then the facts (owner 2026-11-28: what the page is about reads before its counts). */}
                            {description === undefined ? null : <div className="starci-core-page-header-description" data-contract="FONT-2 TONE-2" aria-hidden={isLoading || undefined}>{slot(description, isLoading)}</div>}
                            {meta === undefined ? null : <div className="starci-core-page-header-meta" data-contract="FONT-1 TONE-2" aria-hidden={isLoading || undefined}><HeaderMetaHost>{slot(meta, isLoading)}</HeaderMetaHost></div>}
                        </div>
                    </div>
                    {actions === undefined ? null : <div className="starci-core-page-header-actions" data-contract="GAP-2" aria-hidden={isLoading || undefined}>{slot(actions, isLoading, "block")}</div>}
                </div>
                {hasTier ? null : pageTabs}
            </PageContainerPart>
            {!hasTier || pageTabs === null ? null : (
                <div className="starci-core-page-header-tabrow" data-grammar-page-header-tabrow="views">
                    <PageContainerPart data-contract="PADDING-5" measure={measure}>{pageTabs}</PageContainerPart>
                </div>
            )}
            {!hasTier ? null : (
                <PageContainerPart className="starci-core-page-header-toolbar" data-contract="PADDING-5" measure={measure}>
                    {filterRow === undefined ? toolbar : <PageToolbar {...filterRow} />}
                </PageContainerPart>
            )}
        </div>
    )
}
