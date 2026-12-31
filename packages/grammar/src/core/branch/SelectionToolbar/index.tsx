"use client"

import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type SyntheticEvent } from "react"
import { createPortal } from "react-dom"
import type { GlyphName } from "../../leaf/Icon/glyphs.js"
import type { IconSource } from "../../leaf/Icon/index.js"
import { IconButton } from "../../leaf/IconButton/index.js"
import { Input } from "../Input/index.js"
import { moveFocusBetweenPeers } from "../../navigationKeys.js"
import { useOverlayContainer } from "../../overlayScope.js"
import { SurfaceNesting } from "../../surfaceContext.js"
import { withRegionInert } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"
import type { EditorAnchorRect } from "../CaretMenu/index.js"

/** One formatting or command action in a `SelectionToolbar`. */
export type SelectionToolbarAction = {
    readonly id: string
    /** Accessible name of the action (e.g. "Bold", "Insert link"). */
    readonly label: string
    /** Custom icon source for the action. */
    readonly source?: IconSource
    /** Closed Grammar glyph name when not supplying a custom `source`. */
    readonly glyph?: GlyphName
    /** Whether this formatting mark is currently active on the selection. */
    readonly isActive?: boolean
    /** Whether this action is currently unavailable. */
    readonly isDisabled?: boolean
    /** Called when the user triggers the action. */
    readonly onPress: () => void
}

/** Optional inline input prompt shown inside the toolbar (for example editing or removing a link URL). */
export type SelectionToolbarPrompt = {
    /** Accessible label and placeholder of the input field. */
    readonly label: string
    /** Current input value. */
    readonly value: string
    /** Called as the user edits the value. */
    readonly onValueChange: (value: string) => void
    /** Accessible label of the submit button. */
    readonly submitLabel: string
    /** Called when the user submits the prompt. */
    readonly onSubmit: () => void
    /** Optional accessible label of a secondary remove/clear button. */
    readonly removeLabel?: string
    /** Called when the user presses the remove/clear button. */
    readonly onRemove?: () => void
    /** Called when the user cancels with Escape. */
    readonly onCancel?: () => void
}

export type SelectionToolbarProps = NoChildren & {
    /** Accessible name of the toolbar (`role="toolbar"` and `aria-label`). */
    readonly label: string
    /** Whether the toolbar is currently open. */
    readonly isOpen: boolean
    /** Ordered formatting actions shown in the toolbar row. */
    readonly actions: ReadonlyArray<SelectionToolbarAction>
    /** Optional inline input prompt shown in place of the action row when active. */
    readonly inlinePrompt?: SelectionToolbarPrompt
    /** Optional selection viewport coordinates; when provided, portals into the nearest Grammar root and positions above the selection. Omit when hosted inside an editor-managed portal. */
    readonly anchor?: EditorAnchorRect
    /** Called when the user dismisses the toolbar with Escape. */
    readonly onDismiss?: () => void
}

const VIEWPORT_MARGIN = 8
const SELECTION_OFFSET = 8

const clampAboveSelection = (anchor: EditorAnchorRect, width: number, height: number): { readonly x: number; readonly y: number } => {
    const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN)
    const preferredY = anchor.top - height - SELECTION_OFFSET
    const belowY = (anchor.bottom ?? anchor.top + (anchor.height ?? 0)) + SELECTION_OFFSET
    const y = preferredY >= VIEWPORT_MARGIN ? preferredY : Math.min(belowY, Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN))
    return {
        x: Math.min(Math.max(VIEWPORT_MARGIN, anchor.left), maxX),
        y: Math.max(VIEWPORT_MARGIN, y),
    }
}

/**
 * BRANCH - `SelectionToolbar`: a floating formatting toolbar anchored over a text selection (`role="toolbar"`).
 * Composes `IconButton` (`variant="link"`) with arrow-key navigation, prevents pointer press from collapsing editor
 * selection, supports an optional `inlinePrompt` (for example entering a link URL), and optionally portals into the
 * nearest `.grammar-common-root` when `anchor` coordinates are supplied.
 */
const SelectionToolbarInner = ({
    label,
    isOpen,
    actions,
    inlinePrompt,
    anchor,
    onDismiss,
}: SelectionToolbarProps) => {
    const toolbarRef = useRef<HTMLDivElement>(null)
    const promptInputId = useId()
    const { anchor: overlayAnchor, container } = useOverlayContainer("SelectionToolbar")
    const [coords, setCoords] = useState<{ readonly x: number; readonly y: number } | null>(null)

    // `container` is known one render after the first: a toolbar open from the start is measured once it is drawn there.
    useLayoutEffect(() => {
        if (!isOpen || anchor === undefined || toolbarRef.current === null) {
            setCoords(null)
            return
        }
        const rect = toolbarRef.current.getBoundingClientRect()
        setCoords(clampAboveSelection(anchor, rect.width, rect.height))
    }, [isOpen, anchor, container, actions.length, inlinePrompt !== undefined])

    if (!isOpen) return anchor === undefined ? null : overlayAnchor

    const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
        if (event.key === "Escape") {
            if (inlinePrompt?.onCancel !== undefined) {
                event.preventDefault()
                inlinePrompt.onCancel()
                return
            }
            if (onDismiss !== undefined) {
                event.preventDefault()
                onDismiss()
                return
            }
        }
        if (inlinePrompt !== undefined) return
        moveFocusBetweenPeers(event, "button:not(:disabled)", "horizontal")
    }

    const floatingStyle = coords === null ? undefined : ({
        "--_selection-toolbar-x": `${String(Math.round(coords.x))}px`,
        "--_selection-toolbar-y": `${String(Math.round(coords.y))}px`,
    } as CSSProperties)

    const toolbar = (
        <div
            ref={toolbarRef}
            role="toolbar"
            aria-label={label}
            className="starci-core-selection-toolbar"
            style={floatingStyle}
            data-tier="branch"
            data-component="SelectionToolbar"
            data-grammar-selection-toolbar-floating={anchor === undefined ? "false" : "true"}
            data-grammar-selection-toolbar-mode={inlinePrompt === undefined ? "actions" : "prompt"}
            onMouseDown={inlinePrompt === undefined ? (event) => event.preventDefault() : undefined}
            onKeyDown={handleKeyDown}
        >
            <SurfaceNesting host="overlay">
                {inlinePrompt === undefined ? (
                    actions.map((action) => (
                        <IconButton
                            key={action.id}
                            label={action.label}
                            variant="link"
                            {...(action.source !== undefined ? { source: action.source } : action.glyph !== undefined ? { glyph: action.glyph } : {})}
                            isActive={action.isActive === true}
                            isDisabled={action.isDisabled === true}
                            onPress={action.onPress}
                        />
                    ))
                ) : (
                    <form
                        className="starci-core-selection-toolbar-prompt"
                        data-grammar-selection-toolbar-prompt="true"
                        onSubmit={(event: SyntheticEvent) => {
                            event.preventDefault()
                            inlinePrompt.onSubmit()
                        }}
                    >
                        <Input
                            id={promptInputId}
                            name="selection-toolbar-prompt"
                            label={inlinePrompt.label}
                            isLabelHidden
                            kind="text"
                            placeholder={inlinePrompt.label}
                            value={inlinePrompt.value}
                            onValueChange={inlinePrompt.onValueChange}
                            autoFocus
                        />
                        <IconButton
                            label={inlinePrompt.submitLabel}
                            glyph="send"
                            variant="link"
                            onPress={inlinePrompt.onSubmit}
                        />
                        {inlinePrompt.onRemove !== undefined && inlinePrompt.removeLabel !== undefined ? (
                            <IconButton
                                label={inlinePrompt.removeLabel}
                                glyph="close"
                                variant="link"
                                onPress={inlinePrompt.onRemove}
                            />
                        ) : null}
                    </form>
                )}
            </SurfaceNesting>
        </div>
    )

    if (anchor === undefined) return toolbar
    return (
        <>
            {overlayAnchor}
            {container === null ? null : createPortal(toolbar, container)}
        </>
    )
}

/**
 * Floating formatting toolbar anchored over an editor text selection.
 * Use over text selected in a rich editor; not for a list of words at the caret: `CaretMenu`.
 */
export const SelectionToolbar = withRegionInert(SelectionToolbarInner)
