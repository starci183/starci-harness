"use client"

import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type CSSProperties,
    type KeyboardEvent,
    type PointerEvent,
    type ReactNode,
} from "react"
import { Stand, useStanding } from "../../standingContext.js"

type SplitCustomProperties = CSSProperties & {
    readonly "--_split-leading"?: string
    readonly "--_split-trailing"?: string
}

/** Configuration for one resizable side pane (leading or trailing) in `ResizableSplitPane`. */
export type ResizablePaneConfig = {
    /** The pane content. */
    readonly content: ReactNode
    /** Controlled width in px; omit to let `ResizableSplitPane` manage the width from `defaultWidth`. */
    readonly width?: number
    /** Initial width in px when uncontrolled (defaults to `minWidth`). */
    readonly defaultWidth?: number
    /** Minimum width in px (`aria-valuemin`). */
    readonly minWidth: number
    /** Maximum width in px (`aria-valuemax`). */
    readonly maxWidth: number
    /** Accessible name for the resize separator handle (e.g. "Resize navigation pane"). */
    readonly resizeLabel: string
    /** Called with the clamped width (px) on drag or keyboard step. */
    readonly onWidthChange?: (width: number) => void
    /** Whether this pane can currently be resized by pointer or keyboard. Default true. */
    readonly isResizable?: boolean
}

export type ResizableSplitPaneProps = {
    /** The primary flexible pane (`1fr`). Always present. */
    readonly children: ReactNode
    /** Optional leading resizable pane (start side). */
    readonly leading?: ResizablePaneConfig
    /** Optional trailing resizable pane (end side). */
    readonly trailing?: ResizablePaneConfig
    /** Called when a pointer drag begins or ends on any resize handle. */
    readonly onDraggingChange?: (isDragging: boolean) => void
    /** Optional accessible landmark label for the split workspace. */
    readonly label?: string
}

const KEY_STEP = 16
const KEY_SHIFT_STEP = 48

const clampWidth = (value: number, min: number, max: number): number =>
    Math.min(max, Math.max(min, Math.round(value)))

type Side = "leading" | "trailing"

type CapturedPointer = {
    readonly element: HTMLDivElement
    readonly id: number
}

type SeparatorProps = {
    readonly side: Side
    readonly value: number
    readonly min: number
    readonly max: number
    readonly label: string
    readonly onCommit: (next: number) => void
    readonly onDraggingChange: (isDragging: boolean) => void
}

const SplitSeparator = ({ side, value, min, max, label, onCommit, onDraggingChange }: SeparatorProps) => {
    const [dragging, setDragging] = useState(false)
    const originX = useRef(0)
    const originWidth = useRef(value)
    const latestX = useRef(0)
    const moved = useRef(false)
    const frame = useRef<number | null>(null)
    const capture = useRef<CapturedPointer | null>(null)
    const callbacks = useRef({ onCommit, onDraggingChange, min, max, side })

    useEffect(() => {
        callbacks.current = { onCommit, onDraggingChange, min, max, side }
    })

    const endDrag = useCallback(() => {
        const active = capture.current
        if (active === null) return
        capture.current = null
        if (frame.current !== null) cancelAnimationFrame(frame.current)
        frame.current = null
        if (active.element.hasPointerCapture(active.id)) active.element.releasePointerCapture(active.id)
        setDragging(false)
        callbacks.current.onDraggingChange(false)
    }, [])

    useEffect(() => endDrag, [endDrag])

    const onPointerDown = useCallback((event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0 || capture.current !== null) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        capture.current = { element: event.currentTarget, id: event.pointerId }
        originX.current = event.clientX
        originWidth.current = value
        latestX.current = event.clientX
        moved.current = false
        setDragging(true)
        callbacks.current.onDraggingChange(true)
    }, [value])

    const onPointerMove = useCallback((event: PointerEvent<HTMLDivElement>) => {
        if (capture.current?.id !== event.pointerId) return
        latestX.current = event.clientX
        if (event.clientX !== originX.current) moved.current = true
        if (!moved.current || frame.current !== null) return
        frame.current = requestAnimationFrame(() => {
            frame.current = null
            const { min: lo, max: hi, side: s, onCommit: commit } = callbacks.current
            const delta = s === "leading" ? latestX.current - originX.current : originX.current - latestX.current
            commit(clampWidth(originWidth.current + delta, lo, hi))
        })
    }, [])

    const onKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
        const step = event.shiftKey ? KEY_SHIFT_STEP : KEY_STEP
        const sign = side === "leading" ? 1 : -1
        let next: number | null = null
        if (event.key === "ArrowRight") next = clampWidth(value + sign * step, min, max)
        else if (event.key === "ArrowLeft") next = clampWidth(value - sign * step, min, max)
        else if (event.key === "Home") next = min
        else if (event.key === "End") next = max
        if (next === null) return
        event.preventDefault()
        onCommit(next)
    }, [side, value, min, max, onCommit])

    return (
        <div
            role="separator"
            aria-orientation="vertical"
            aria-label={label}
            aria-valuenow={value}
            aria-valuemin={min}
            aria-valuemax={max}
            tabIndex={0}
            className="starci-core-split-handle"
            data-grammar-split-handle={side}
            data-dragging={dragging ? "true" : undefined}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onLostPointerCapture={endDrag}
            onKeyDown={onKeyDown}
        />
    )
}

/**
 * FRAME - `ResizableSplitPane`: a two- or three-column workspace split with interactive pointer-capture
 * and keyboard-accessible vertical resize separators (`role="separator"`, Arrow/Home/End keys).
 * Supports both controlled (`width` + `onWidthChange`) and uncontrolled (`defaultWidth`) pane widths.
 */
export const ResizableSplitPane = ({
    children,
    leading,
    trailing,
    onDraggingChange,
    label,
}: ResizableSplitPaneProps) => {
    const [ownLeading, setOwnLeading] = useState<number>(() =>
        leading === undefined ? 0 : clampWidth(leading.defaultWidth ?? leading.minWidth, leading.minWidth, leading.maxWidth),
    )
    const [ownTrailing, setOwnTrailing] = useState<number>(() =>
        trailing === undefined ? 0 : clampWidth(trailing.defaultWidth ?? trailing.minWidth, trailing.minWidth, trailing.maxWidth),
    )
    const [isDragging, setIsDragging] = useState(false)
    // The primary region is painted white unless the split itself stands in a pane or a card (the stylesheet says the same).
    const { isInPane, isOnHost } = useStanding()

    const leadingWidth = leading === undefined ? undefined : clampWidth(leading.width ?? ownLeading, leading.minWidth, leading.maxWidth)
    const trailingWidth = trailing === undefined ? undefined : clampWidth(trailing.width ?? ownTrailing, trailing.minWidth, trailing.maxWidth)

    const handleDragChange = useCallback((next: boolean) => {
        setIsDragging(next)
        onDraggingChange?.(next)
    }, [onDraggingChange])

    const commitLeading = useCallback((next: number) => {
        setOwnLeading(next)
        leading?.onWidthChange?.(next)
    }, [leading])

    const commitTrailing = useCallback((next: number) => {
        setOwnTrailing(next)
        trailing?.onWidthChange?.(next)
    }, [trailing])

    const style: SplitCustomProperties = {
        ...(leadingWidth === undefined ? {} : { "--_split-leading": `${String(leadingWidth)}px` }),
        ...(trailingWidth === undefined ? {} : { "--_split-trailing": `${String(trailingWidth)}px` }),
    }

    const leadingResizable = leading !== undefined && leading.isResizable !== false
    const trailingResizable = trailing !== undefined && trailing.isResizable !== false

    return (
        <div
            className="starci-core-split-pane"
            data-component="ResizableSplitPane"
            data-tier="frame"
            data-grammar-split-leading={leading === undefined ? "absent" : "present"}
            data-grammar-split-trailing={trailing === undefined ? "absent" : "present"}
            data-dragging={isDragging ? "true" : undefined}
            {...(label === undefined ? {} : { role: "region", "aria-label": label })}
            style={style}
        >
            {leading === undefined ? null : (
                <div className="starci-core-split-region" data-grammar-split-region="leading">
                    {leading.content}
                    {leadingResizable && leadingWidth !== undefined ? (
                        <SplitSeparator
                            side="leading"
                            value={leadingWidth}
                            min={leading.minWidth}
                            max={leading.maxWidth}
                            label={leading.resizeLabel}
                            onCommit={commitLeading}
                            onDraggingChange={handleDragChange}
                        />
                    ) : null}
                </div>
            )}
            <div className="starci-core-split-region" data-grammar-split-region="primary">
                <Stand isOnWhitePane={isInPane !== true && isOnHost !== true}>{children}</Stand>
            </div>
            {trailing === undefined ? null : (
                <div className="starci-core-split-region" data-grammar-split-region="trailing">
                    {trailingResizable && trailingWidth !== undefined ? (
                        <SplitSeparator
                            side="trailing"
                            value={trailingWidth}
                            min={trailing.minWidth}
                            max={trailing.maxWidth}
                            label={trailing.resizeLabel}
                            onCommit={commitTrailing}
                            onDraggingChange={handleDragChange}
                        />
                    ) : null}
                    {trailing.content}
                </div>
            )}
        </div>
    )
}
