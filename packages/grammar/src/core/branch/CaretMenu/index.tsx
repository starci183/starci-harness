"use client"

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { ListBox, type ListBoxItem } from "../ListBox/index.js"
import { useOverlayContainer } from "../../overlayScope.js"
import { SurfaceNesting } from "../../surfaceContext.js"
import { withRegionInert } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"

/** Viewport coordinates of the caret or text selection anchoring a floating editor menu. */
export type EditorAnchorRect = {
    readonly left: number
    readonly top: number
    readonly bottom?: number
    readonly width?: number
    readonly height?: number
}

/** One suggestion or command row inside a `CaretMenu`. */
export type CaretMenuItem = {
    readonly id: string
    readonly label: string
    readonly description?: string
    readonly leading?: ReactNode
    readonly isDisabled?: boolean
}

export type CaretMenuProps = NoChildren & {
    /** Accessible name of the suggestion list (e.g. "Insert block", "Mention record"). */
    readonly label: string
    /** Whether the caret menu is currently open. */
    readonly isOpen: boolean
    /** Ordered suggestion items to choose from. */
    readonly items: ReadonlyArray<CaretMenuItem>
    /** Currently highlighted item id (kept scrolled into view while the editor holds caret focus). */
    readonly activeId?: string
    /** Called when the user selects an item. */
    readonly onSelect: (itemId: string) => void
    /** Called when the user dismisses the menu with Escape. */
    readonly onDismiss?: () => void
    /** Optional caret viewport coordinates; when provided, portals into the nearest Grammar root and positions as a floating menu. Omit when hosted inside an editor-managed portal. */
    readonly anchor?: EditorAnchorRect
    /** True while suggestions are loading. */
    readonly isLoading?: boolean
    /** Content shown when `items` is empty and not loading. */
    readonly emptyContent?: ReactNode
}

const VIEWPORT_MARGIN = 8
const CARET_OFFSET = 6

const clampPosition = (x: number, y: number, width: number, height: number): { readonly x: number; readonly y: number } => {
    const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN)
    const maxY = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN)
    return {
        x: Math.min(Math.max(VIEWPORT_MARGIN, x), maxX),
        y: Math.min(Math.max(VIEWPORT_MARGIN, y), maxY),
    }
}

/**
 * BRANCH - `CaretMenu`: a caret-anchored suggestion/command menu for rich text editors (slash commands, mentions,
 * note links, tags). Keeps editor focus intact on pointer press, scrolls the active suggestion into view, and
 * optionally portals into the nearest `.grammar-common-root` at the supplied caret `anchor`.
 */
const CaretMenuInner = ({
    label,
    isOpen,
    items,
    activeId,
    onSelect,
    onDismiss,
    anchor,
    isLoading = false,
    emptyContent,
}: CaretMenuProps) => {
    const panelRef = useRef<HTMLDivElement>(null)
    const { anchor: overlayAnchor, container } = useOverlayContainer("CaretMenu")
    const [coords, setCoords] = useState<{ readonly x: number; readonly y: number } | null>(null)

    useEffect(() => {
        if (!isOpen || activeId === undefined || panelRef.current === null) return
        const escaped = typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(activeId) : activeId
        panelRef.current.querySelector(`[data-key="${escaped}"]`)?.scrollIntoView({ block: "nearest" })
    }, [isOpen, activeId])

    useLayoutEffect(() => {
        if (!isOpen || anchor === undefined || panelRef.current === null) {
            setCoords(null)
            return
        }
        const rect = panelRef.current.getBoundingClientRect()
        const baseY = (anchor.bottom ?? anchor.top + (anchor.height ?? 0)) + CARET_OFFSET
        setCoords(clampPosition(anchor.left, baseY, rect.width, rect.height))
    }, [isOpen, anchor, items.length])

    if (!isOpen) return anchor === undefined ? null : overlayAnchor

    const listItems: ReadonlyArray<ListBoxItem> = items.map((item) => ({
        id: item.id,
        label: item.label,
        ...(item.description === undefined ? {} : { description: item.description }),
        ...(item.leading === undefined ? {} : { labelLeading: item.leading }),
        ...(item.isDisabled === undefined ? {} : { isDisabled: item.isDisabled }),
    }))

    const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
        if (event.key === "Escape" && onDismiss !== undefined) {
            event.preventDefault()
            onDismiss()
        }
    }

    const floatingStyle = coords === null ? undefined : ({
        "--_caret-menu-x": `${String(Math.round(coords.x))}px`,
        "--_caret-menu-y": `${String(Math.round(coords.y))}px`,
    } as CSSProperties)

    const panel = (
        <div
            ref={panelRef}
            className="starci-core-caret-menu"
            style={floatingStyle}
            data-tier="branch"
            data-component="CaretMenu"
            data-grammar-caret-menu-floating={anchor === undefined ? "false" : "true"}
            onMouseDown={(event) => event.preventDefault()}
            onKeyDown={handleKeyDown}
        >
            <SurfaceNesting host="overlay">
                <ListBox
                    label={label}
                    items={listItems}
                    size="md"
                    descriptionLines={1}
                    selectionMode="single"
                    selectionIndicator="none"
                    selectedIds={activeId === undefined ? [] : [activeId]}
                    onSelectionChange={(ids) => {
                        const picked = ids[0] ?? activeId
                        if (picked !== undefined) onSelect(picked)
                    }}
                    isLoading={isLoading && items.length === 0}
                    {...(emptyContent === undefined ? {} : { emptyContent })}
                />
            </SurfaceNesting>
        </div>
    )

    if (anchor === undefined) return panel
    return (
        <>
            {overlayAnchor}
            {container === null ? null : createPortal(panel, container)}
        </>
    )
}

/**
 * Floating caret-anchored suggestion menu for rich text editors.
 * Use in a rich editor, for a list at the caret while the reader types, focus staying in the editor; not for a button's commands: `DropdownMenu`.
 */
export const CaretMenu = withRegionInert(CaretMenuInner)
