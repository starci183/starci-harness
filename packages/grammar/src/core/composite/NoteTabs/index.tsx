"use client"

import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from "react"
import { Icon } from "../../leaf/Icon/index.js"
import { HeroPushPin, HeroXMark } from "../../leaf/Icon/heroicons.js"
import { withRegionInert } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"

/** One open note: its title, a glyph, whether it holds unsaved changes and whether it is pinned. */
export type NoteTab = {
    readonly id: string
    readonly title: string
    /** A glyph before the title, drawn as given. */
    readonly icon?: ReactNode
    /** Unsaved changes: a dot where the close button stands until the tab is pointed at or current. */
    readonly isDirty?: boolean
    /** Pinned: a pin in place of the close button; a middle click does not close it. */
    readonly isPinned?: boolean
}

export type NoteTabsProps = NoChildren & {
    readonly tabs: readonly NoteTab[]
    readonly activeId?: string | undefined
    readonly onSelect: (id: string) => void
    /** Close a tab: its close button, a middle click, or Delete on the focused tab. */
    readonly onClose: (id: string) => void
    /** The tab list's accessible name ("Ghi chú đang mở"). */
    readonly label?: string
    /** The close button's name for a tab, given its title ("Đóng Bảng giá dịch vụ"). Default: "Close" and the title. */
    readonly closeLabel?: (title: string) => string
    /** The pinned mark's name ("Đã ghim"). */
    readonly pinnedLabel?: string
    /** After the last tab, outside the scroll (a "+" `IconButton variant="border"` that opens a new note). */
    readonly trailing?: ReactNode
}

/**
 * Use when several notes are open above a vault's editor; not when a page switches views: `Tabs`.
 *
 * COMPOSITE - `NoteTabs` (0.64.43): the tabs of the notes open above an editor. A tab is a glyph, the title (cut with an ellipsis) and its
 * close button; the current tab stands on the editor's ground with the accent line under it, the others on the secondary surface. Too many
 * tabs scroll sideways (the current one scrolled into view), the `trailing` slot staying in place after them. A middle click closes a tab,
 * Delete closes the focused one, the arrows move between tabs. A tab with unsaved changes shows a dot; a pinned one a pin and no close.
 */
export const NoteTabs = withRegionInert(({ tabs, activeId, onSelect, onClose, label = "Tabs", closeLabel = (title) => `Close ${title}`, pinnedLabel = "Pinned", trailing }: NoteTabsProps) => {
    const list = useRef<HTMLDivElement>(null)
    useEffect(() => {
        const current = list.current?.querySelector<HTMLElement>('[data-active="true"]')
        current?.scrollIntoView({ block: "nearest", inline: "nearest" })
    }, [activeId])
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>, tab: NoteTab, index: number): void => {
        if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
            const next = tabs[(index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length]
            if (next === undefined) return
            event.preventDefault()
            list.current?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(next.id)}"]`)?.focus()
        } else if (event.key === "Enter" || event.key === " ") {
            event.preventDefault()
            onSelect(tab.id)
        } else if (event.key === "Delete" && tab.isPinned !== true) {
            event.preventDefault()
            onClose(tab.id)
        }
    }
    const onAuxClick = (event: MouseEvent<HTMLDivElement>, tab: NoteTab): void => {
        if (event.button !== 1 || tab.isPinned === true) return
        event.preventDefault()
        onClose(tab.id)
    }
    return (
        <div className="starci-core-note-tabs" data-tier="composite" data-component="NoteTabs">
            <div ref={list} className="starci-core-note-tabs-list" role="tablist" aria-label={label}>
                {tabs.map((tab, index) => {
                    const isActive = tab.id === activeId
                    return (
                        <div
                            key={tab.id}
                            role="tab"
                            className="starci-core-note-tab"
                            data-tab-id={tab.id}
                            data-active={isActive ? "true" : "false"}
                            data-dirty={tab.isDirty === true ? "true" : "false"}
                            aria-selected={isActive}
                            tabIndex={isActive || (activeId === undefined && index === 0) ? 0 : -1}
                            title={tab.title}
                            onClick={() => onSelect(tab.id)}
                            onMouseDown={(event) => {
                                // A middle press would start the browser's auto-scroll; the click it ends closes the tab.
                                if (event.button === 1) event.preventDefault()
                            }}
                            onAuxClick={(event) => onAuxClick(event, tab)}
                            onKeyDown={(event) => onKeyDown(event, tab, index)}
                        >
                            {tab.icon === undefined ? null : <span className="starci-core-note-tab-icon" aria-hidden="true">{tab.icon}</span>}
                            <span className="starci-core-note-tab-title">{tab.title}</span>
                            {tab.isPinned === true ? (
                                <span className="starci-core-note-tab-end" data-grammar-note-tab-end="pin" role="img" aria-label={pinnedLabel}>
                                    <Icon source={HeroPushPin} usage="text" />
                                </span>
                            ) : (
                                <span className="starci-core-note-tab-end">
                                    {tab.isDirty === true ? <span className="starci-core-note-tab-dirty" aria-hidden="true" /> : null}
                                    <button
                                        type="button"
                                        className="starci-core-note-tab-close"
                                        aria-label={closeLabel(tab.title)}
                                        tabIndex={-1}
                                        onClick={(event) => {
                                            event.stopPropagation()
                                            onClose(tab.id)
                                        }}
                                    >
                                        <Icon source={HeroXMark} usage="text" />
                                    </button>
                                </span>
                            )}
                        </div>
                    )
                })}
            </div>
            {trailing === undefined ? null : <div className="starci-core-note-tabs-trailing">{trailing}</div>}
        </div>
    )
})
