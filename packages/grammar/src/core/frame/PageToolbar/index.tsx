"use client"

import { useState, type ReactNode } from "react"
import { Tabs, type SecondaryTabsProps } from "../../branch/Tabs/index.js"
import { TagGroup, type TagGroupItem } from "../../composite/TagGroup/index.js"
import { Button } from "../../leaf/Button/index.js"
import { Badge } from "../../leaf/Badge/index.js"
import { SkeletonPlaceholder } from "../../leaf/Skeleton/index.js"
import { TextAction } from "../../leaf/TextAction/index.js"
import { LoadingScope, useIsLoading } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"
import { TabsLineHost } from "../../zoneContext.js"
import { Drawer } from "../Drawer/index.js"

/** The active filter values as removable chips: the reader sees what narrows the list and drops one with its remove button. */
export type PageToolbarChips = {
    /** Names the chip group, e.g. "Bộ lọc đang dùng". */
    readonly label: string
    readonly items: ReadonlyArray<TagGroupItem>
    /** Removes the chips of these ids (the remove button, or Delete on a focused chip). */
    readonly onRemove: (ids: ReadonlyArray<string>) => void
    /** The accessible name of one chip's remove button, e.g. `(label) => \`Bỏ lọc ${label}\``. */
    readonly removeLabel: (label: string) => string
}

/** The action that drops every filter at once ("Xoá lọc"). Words are the app's. */
export type PageToolbarClear = {
    readonly label: string
    readonly onClear: () => void
}

/**
 * The phone collapse (owner 2026-12-02): where the toolbar is narrower than 30rem (a 390 phone), its `end` controls, chips and clear action fold behind
 * ONE border `Button` (the app's word, "Lọc") carrying the count of active filters as a chip; it opens them in a bottom sheet (`Drawer placement="bottom"`,
 * titled by the same word). The tabs stay on the row.
 */
export type PageToolbarCollapse = {
    /** The button's word and the sheet's title, e.g. "Lọc". */
    readonly label: string
    /** How many filters are active; a grey count chip after the word, hidden at 0 or when unknown. */
    readonly count?: number
    /** The accessible name of the sheet's close button, e.g. "Đóng". */
    readonly closeLabel: string
}

/** Row 1 of a tab tuple: the views that switch the whole page (or the whole pane), drawn flush on the head's line. */
export type ViewTabsRow = Omit<SecondaryTabsProps, "appearance" | "inset" | "kind" | "shape"> & { readonly kind?: "views" }

/**
 * Row 2 of a tab tuple: compact filter tabs inside the view row 1 shows, on the toolbar tier closed by one hairline. `lead` is a label on the SAME
 * row, left of the tabs behind a short vertical divider (only when it adds information, "Phiên bản 3"); `end` holds the dropdowns or the search,
 * pushed to the row's end; `chips` and `clear` are the active filters and "Xoá lọc"; `collapse` folds `end`, the chips and the clear on a phone.
 */
export type FilterTabsRow = Omit<SecondaryTabsProps, "appearance" | "inset" | "kind" | "shape" | "end"> & {
    readonly kind: "filter"
    readonly lead?: ReactNode
    readonly end?: ReactNode
    readonly chips?: PageToolbarChips
    readonly clear?: PageToolbarClear
    readonly collapse?: PageToolbarCollapse
}

/** The tab rows of a page header or a pane head: views alone, or views and the filter row under them. A third row is a type error (no level 3: a dropdown in `end`). */
export type TabRows = readonly [ViewTabsRow] | readonly [ViewTabsRow, FilterTabsRow]

/** The tabs the toolbar draws: compact underline tabs; the toolbar owns their look and their inset. */
export type PageToolbarTabs = Omit<SecondaryTabsProps, "appearance" | "inset" | "shape">

export type PageToolbarProps = NoChildren & {
    /** Names the toolbar group for assistive technology, e.g. "Lọc theo trạng thái". */
    readonly label: string
    /** A label on the tabs' row, left of them behind a short vertical divider; never stacked above them. */
    readonly lead?: ReactNode
    /** The level-2 filter tabs (compact underline). */
    readonly tabs?: PageToolbarTabs
    /**
     * The search of the view (a `SearchField`), after the lead and the tabs: it takes the room the row has left and gives way first, so the filters and
     * the actions after it keep their size on one row. On a phone it keeps the row and the filters fold (with `collapse`) or wrap under it.
     */
    readonly search?: ReactNode
    /** The row's dropdowns or toggles (a `Select appearance="compact"`, a `Tabs appearance="primary"`), pushed to the end of the row. */
    readonly filters?: ReactNode
    /**
     * The view's commands (border `Button`s: "New folder", "Upload"), after the filters at the very end of the row. They never fold into the phone sheet;
     * the page's one primary command stays in the head, so these are border buttons.
     */
    readonly actions?: ReactNode
    /** The active filter values as removable chips, on a row under the tabs and dropdowns. */
    readonly chips?: PageToolbarChips
    /** "Xoá lọc": after the last chip (or alone on the chip row when no chip is drawn). Give it only while a filter is active. */
    readonly clear?: PageToolbarClear
    /** The phone collapse: without it the toolbar wraps on a phone; with it the dropdowns, chips and clear fold behind one button and its bottom sheet. */
    readonly collapse?: PageToolbarCollapse
    /** The filter values are unresolved (STATE-8): the tab labels stay real, the counts, dropdowns and chips keep their boxes under a shimmer. */
    readonly isLoading?: boolean
}

/** Row 2 of a tuple as the toolbar that draws it: its strip becomes the compact tabs, its `end` the dropdowns. */
export const toolbarOfRow = ({ lead, end, chips, clear, collapse, ...tabs }: FilterTabsRow): PageToolbarProps => ({
    label: tabs.label,
    tabs,
    ...(lead === undefined ? {} : { lead }),
    ...(end === undefined ? {} : { filters: end }),
    ...(chips === undefined ? {} : { chips }),
    ...(clear === undefined ? {} : { clear }),
    ...(collapse === undefined ? {} : { collapse }),
})

/** The chips, with the clear action as the group's own clear-all after the last chip; the clear alone when no chip is given. */
const ChipRow = ({ chips, clear, isLoading }: { readonly chips: PageToolbarChips | undefined; readonly clear: PageToolbarClear | undefined; readonly isLoading: boolean }) => {
    if (chips !== undefined && chips.items.length > 0) {
        const removal = { label: chips.label, items: chips.items, size: "sm", onRemove: chips.onRemove, removeLabel: chips.removeLabel, isLoading } as const
        return clear === undefined
            ? <TagGroup {...removal} />
            : <TagGroup {...removal} onClearAll={clear.onClear} clearAllLabel={clear.label} />
    }
    return clear === undefined ? null : <TextAction isLoading={isLoading} onPress={clear.onClear}>{clear.label}</TextAction>
}

/**
 * THE TOOLBAR TIER (owner 2026-12-02): the row under the level-1 tab line that narrows the one view shown. It holds, in this order, an optional lead
 * (a label, or the breadcrumb of the open folder) and its short divider, the compact level-2 filter tabs, the search that grows into the room left, the
 * dropdowns and toggles pushed to the row's end, then the view's border commands; the active filters follow as removable chips
 * with the "Xoá lọc" action on a row of their own. A third level of choice is never a third tab row: it is a dropdown here.
 *
 * The page header draws it for row 2 of its tab tuple (inside the sticky band, 8 under the tab line, 8 above the band's one closing hairline); a pane
 * head draws it for row 2 of the pane's tuple; an app may also put it in `PageHeader toolbar` for filters that are not tabs. It is a frame: it arranges
 * the app's controls and owns one overlay (the phone's bottom sheet), and adds no words of its own.
 */
export const PageToolbar = ({ label, lead, tabs, search, filters, actions, chips, clear, collapse, isLoading: ownLoading }: PageToolbarProps) => {
    const isLoading = useIsLoading(ownLoading)
    const [isSheetOpen, setSheetOpen] = useState(false)
    const hasChips = (chips !== undefined && chips.items.length > 0) || clear !== undefined
    const filtersPart = filters === undefined ? null : isLoading ? <SkeletonPlaceholder shape="block">{filters}</SkeletonPlaceholder> : filters
    const count = collapse?.count
    const countChip = count === undefined || count === 0 ? undefined : <span className="starci-core-tab-count" data-grammar-tab-count="true"><Badge kind="count" tone="neutral">{String(count)}</Badge></span>
    const folds = collapse !== undefined && (filters !== undefined || hasChips)
    // Folded, this toolbar is one button: the page header then gives it the end of the tabs' or the title's line, never a line of its own.
    const isLone = folds && lead === undefined && tabs === undefined && search === undefined && actions === undefined
    return (
        <div
            role="group"
            aria-label={label}
            className="starci-core-page-toolbar"
            data-component="PageToolbar"
            data-tier="frame"
            data-contract="GAP-2"
            data-grammar-toolbar-collapse={collapse === undefined ? "none" : "narrow"}
            {...(isLone ? { "data-grammar-toolbar-lone": "true" } : {})}
            {...(isLoading ? { "aria-busy": true, "data-loading": "true" } : {})}
        >
            <div className="starci-core-page-toolbar-row" data-contract="GAP-2">
                {lead === undefined ? null : (
                    <>
                        <span className="starci-core-page-toolbar-lead">{lead}</span>
                        <span className="starci-core-page-toolbar-divider" aria-hidden="true" />
                    </>
                )}
                {tabs === undefined ? null : (
                    <div className="starci-core-page-toolbar-tabs">
                        <LoadingScope isLoading={isLoading}>
                            <TabsLineHost><Tabs {...tabs} kind={tabs.kind ?? "filter"} inset="none" /></TabsLineHost>
                        </LoadingScope>
                    </div>
                )}
                {search === undefined ? null : (
                    <div className="starci-core-page-toolbar-search">
                        <LoadingScope isLoading={isLoading}>{search}</LoadingScope>
                    </div>
                )}
                {filtersPart === null && !folds && actions === undefined ? null : (
                    <div className="starci-core-page-toolbar-end" data-contract="GAP-2">
                        {filtersPart === null ? null : <div className="starci-core-page-toolbar-filters" data-contract="GAP-2">{filtersPart}</div>}
                        {!folds || collapse === undefined ? null : (
                            <span className="starci-core-page-toolbar-collapse">
                                <Drawer
                                    title={collapse.label}
                                    closeLabel={collapse.closeLabel}
                                    placement="bottom"
                                    showHandle
                                    isOpen={isSheetOpen}
                                    onOpenChange={setSheetOpen}
                                    trigger={<Button variant="border" isLoading={isLoading} {...(countChip === undefined ? {} : { endContent: countChip })}>{collapse.label}</Button>}
                                >
                                    <div className="starci-core-page-toolbar-sheet" data-contract="GAP-3">
                                        {filters === undefined ? null : <div className="starci-core-page-toolbar-sheet-filters" data-contract="GAP-2">{filters}</div>}
                                        <ChipRow chips={chips} clear={clear} isLoading={false} />
                                    </div>
                                </Drawer>
                            </span>
                        )}
                        {actions === undefined ? null : <div className="starci-core-page-toolbar-actions" data-contract="GAP-2">{actions}</div>}
                    </div>
                )}
            </div>
            {hasChips ? (
                <div className="starci-core-page-toolbar-chips" data-contract="GAP-2">
                    <ChipRow chips={chips} clear={clear} isLoading={isLoading} />
                </div>
            ) : null}
        </div>
    )
}
