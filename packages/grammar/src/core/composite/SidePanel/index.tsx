"use client"

import { useId, useRef, type KeyboardEvent, type ReactNode } from "react"
import { Focusable } from "react-aria-components"
import { SidePanelContext } from "../../sidePanelContext.js"
import { Tooltip } from "../../branch/Tooltip/index.js"
import { withRegionInert } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"

/** One view of the side panel: its glyph and name on the icon row, a count, and what it shows. */
export type SidePanelTab = {
    readonly id: string
    /** The glyph on the icon row, drawn as given. */
    readonly icon: ReactNode
    /** The name: the tooltip, the tab's accessible name and the panel's. */
    readonly label: string
    /** How many things the view lists (links in, outline headings); 0 draws nothing. */
    readonly count?: number
    /** The view, drawn below the icon row while the tab is current. */
    readonly content: ReactNode
}

export type SidePanelProps = NoChildren & {
    readonly tabs: readonly SidePanelTab[]
    readonly activeId: string
    readonly onSelect: (id: string) => void
    /** The tab row's accessible name ("Bảng bên"). */
    readonly label?: string
}

/**
 * Use when a vault shows the views of the open note in the `right` of `VaultFrame`; not for page tabs: `Tabs`.
 *
 * COMPOSITE - `SidePanel` (0.64.43; an underline strip since 0.64.55): the side pane of a vault (`VaultFrame` slot `right`): an underline
 * tab strip at the top (links in, links out, outline, tags, a local graph), no ground and no frame, the tabs sharing its width, each its glyph
 * with its count right beside it and named in a tooltip, the current one in the accent ink on the accent underline; the strip is as tall as
 * the NoteTabs row and ends on the same line. Under it the open view's name and count, then the view, scrolling on its own. Only the current
 * view is drawn. A tab list for assistive technology: the arrows move between tabs, the panel is named by its tab.
 */
export const SidePanel = withRegionInert(({ tabs, activeId, onSelect, label = "Side panel" }: SidePanelProps) => {
    const base = useId()
    const row = useRef<HTMLDivElement>(null)
    const active = tabs.find((tab) => tab.id === activeId) ?? tabs[0]
    const countOf = (tab: SidePanelTab): string | null => (tab.count === undefined || tab.count <= 0 ? null : tab.count > 99 ? "99+" : String(tab.count))
    const activeCount = active === undefined ? null : countOf(active)
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return
        const index = tabs.findIndex((tab) => tab.id === active?.id)
        const next = tabs[(index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length]
        if (next === undefined) return
        event.preventDefault()
        onSelect(next.id)
        row.current?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(next.id)}"]`)?.focus()
    }
    return (
        <div className="starci-core-side-panel" data-tier="composite" data-component="SidePanel">
            <div ref={row} className="starci-core-side-panel-tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
                {tabs.map((tab) => {
                    const isActive = tab.id === active?.id
                    const count = countOf(tab)
                    return (
                        <Tooltip
                            key={tab.id}
                            content={tab.label}
                            placement="bottom"
                            trigger={
                                <Focusable>
                                <button
                                    type="button"
                                    className="starci-core-side-panel-tab"
                                    data-tab-id={tab.id}
                                    data-active={isActive ? "true" : "false"}
                                    role="tab"
                                    id={`${base}-tab-${tab.id}`}
                                    aria-selected={isActive}
                                    aria-controls={`${base}-panel`}
                                    aria-label={count === null ? tab.label : `${tab.label} (${count})`}
                                    tabIndex={isActive ? 0 : -1}
                                    onClick={() => onSelect(tab.id)}
                                >
                                    <span className="starci-core-side-panel-glyph" aria-hidden="true">{tab.icon}</span>
                                    {count === null ? null : <span className="starci-core-side-panel-count" aria-hidden="true">{count}</span>}
                                </button>
                                </Focusable>
                            }
                        />
                    )
                })}
            </div>
            {active === undefined ? null : (
                <p className="starci-core-side-panel-title" aria-hidden="true">
                    <span>{active.label}</span>
                    {activeCount === null ? null : <span className="starci-core-side-panel-title-count">{activeCount}</span>}
                </p>
            )}
            {active === undefined ? null : (
                <div className="starci-core-side-panel-body" role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-tab-${active.id}`} tabIndex={0}>
                    <SidePanelContext.Provider value={true}>{active.content}</SidePanelContext.Provider>
                </div>
            )}
        </div>
    )
})
