"use client"

import { useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type ReactNode } from "react"
import { IconButton } from "../../leaf/IconButton/index.js"
import { TablerLayoutSidebar, TablerLayoutSidebarRight } from "../../leaf/Icon/tabler.js"
import { Drawer } from "../Drawer/index.js"
import { Stand } from "../../standingContext.js"

/** The two side panes of a vault. */
export type VaultSide = "left" | "right"

export type VaultFrameProps = {
    /** The glyph column at the far start (a `Ribbon`). On a phone it stands inside the left sheet. */
    readonly ribbon?: ReactNode
    /** The explorer (a `FileTree` and its head). */
    readonly left?: ReactNode
    /** The note: its editor, a graph, a record. */
    readonly center: ReactNode
    /** The head row of the centre, between the two pane buttons (the `NoteTabs`). */
    readonly centerHead?: ReactNode
    /** The side panel (a `SidePanel`). */
    readonly right?: ReactNode
    /** The bar at the foot (a `StatusBar`). */
    readonly status?: ReactNode
    /** The left pane's name: its toggle button, its sheet's title on a phone and its resize handle ("Tệp"). */
    readonly leftLabel: string
    /** The right pane's name ("Bảng bên"). */
    readonly rightLabel: string
    /** The sheets' close button ("Đóng"). */
    readonly closeLabel?: string
    /** The whole frame's accessible name. */
    readonly label?: string
    /** Whether each side pane is shown at desktop width, controlled; with `onSideOpenChange`. Default: both shown. */
    readonly isLeftOpen?: boolean
    readonly isRightOpen?: boolean
    readonly onSideOpenChange?: (side: VaultSide, isOpen: boolean) => void
    /** The widths of the side panes in CSS pixels at first (default 260 and 300); the person drags or keys them between 180 and 560. */
    readonly defaultLeftWidth?: number
    readonly defaultRightWidth?: number
    /** A width settled after a drag or a key (to keep it for the next visit). */
    readonly onWidthChange?: (side: VaultSide, width: number) => void
    /** On a phone, the side open as a sheet, controlled (close it when a note opens from the explorer); with `onSheetChange`. */
    readonly sheet?: VaultSide | null
    readonly onSheetChange?: (sheet: VaultSide | null) => void
}

const PHONE_MAX_PX = 767.68
const PHONE_QUERY = `(max-width: ${PHONE_MAX_PX}px)`
const MIN_WIDTH = 180
const MAX_WIDTH = 560
const KEY_STEP = 16

const subscribePhone = (notify: () => void): (() => void) => {
    if (typeof window === "undefined") return () => undefined
    const query = window.matchMedia(PHONE_QUERY)
    query.addEventListener("change", notify)
    return () => query.removeEventListener("change", notify)
}
const isPhone = (): boolean => typeof window !== "undefined" && window.matchMedia(PHONE_QUERY).matches
const clamp = (width: number): number => Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)))

type HandleProps = {
    readonly side: VaultSide
    readonly label: string
    readonly width: number
    readonly onWidth: (width: number) => void
    readonly onSettle: (width: number) => void
}

/** The edge between a side pane and the centre: drag it, or focus it and use the arrows (Home and End for the narrowest and widest). */
const ResizeHandle = ({ side, label, width, onWidth, onSettle }: HandleProps) => {
    const drag = useRef<{ x: number; width: number; last: number } | null>(null)
    const sign = side === "left" ? 1 : -1
    const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
        if (event.button !== 0) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { x: event.clientX, width, last: width }
    }
    const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
        const at = drag.current
        if (at === null) return
        at.last = clamp(at.width + sign * (event.clientX - at.x))
        onWidth(at.last)
    }
    const onPointerUp = (): void => {
        const at = drag.current
        drag.current = null
        if (at !== null && at.last !== at.width) onSettle(at.last)
    }
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
        const next =
            event.key === "ArrowLeft" ? width - sign * KEY_STEP : event.key === "ArrowRight" ? width + sign * KEY_STEP : event.key === "Home" ? MIN_WIDTH : event.key === "End" ? MAX_WIDTH : null
        if (next === null) return
        event.preventDefault()
        const settled = clamp(next)
        onWidth(settled)
        onSettle(settled)
    }
    return (
        <div
            className="starci-core-vault-handle"
            data-side={side}
            role="separator"
            aria-orientation="vertical"
            aria-label={label}
            aria-valuemin={MIN_WIDTH}
            aria-valuemax={MAX_WIDTH}
            aria-valuenow={width}
            tabIndex={0}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={onKeyDown}
        />
    )
}

/**
 * FRAME - `VaultFrame` (0.64.43): the shell of a vault page: the `ribbon` column at the far start, the `left` explorer, the `center` note
 * under its head row (`centerHead`, the `NoteTabs`, between the two pane buttons the frame draws), the `right` side panel and the `status`
 * bar at the foot. It fills the height its page gives it and never scrolls as a whole: each pane scrolls on its own.
 *
 * At desktop width the side panes are resizable (drag the edge, or focus it and use the arrows) and each collapses with its button in the head
 * row (`isLeftOpen`, `isRightOpen`, `onSideOpenChange`, or kept by the frame). Below 48rem the side panes leave the row and become sheets
 * (`Drawer`, the left one holding the ribbon too), opened by the same two buttons, named `leftLabel` and `rightLabel`.
 * Contract: A11Y-2, OVERFLOW-3, RESPONSIVE-1, DNA-COMMON-ONE-SCROLL-OWNER (each pane owns its scroll).
 */
export const VaultFrame = ({
    ribbon,
    left,
    center,
    centerHead,
    right,
    status,
    leftLabel,
    rightLabel,
    closeLabel,
    label,
    isLeftOpen,
    isRightOpen,
    onSideOpenChange,
    defaultLeftWidth = 260,
    defaultRightWidth = 300,
    onWidthChange,
    sheet: givenSheet,
    onSheetChange,
}: VaultFrameProps) => {
    const phone = useSyncExternalStore(subscribePhone, isPhone, () => false)
    const [ownOpen, setOwnOpen] = useState<Readonly<Record<VaultSide, boolean>>>({ left: true, right: true })
    const [ownSheet, setOwnSheet] = useState<VaultSide | null>(null)
    const sheet = givenSheet === undefined ? ownSheet : givenSheet
    const setSheet = (next: VaultSide | null): void => {
        if (givenSheet === undefined) setOwnSheet(next)
        onSheetChange?.(next)
    }
    const [widths, setWidths] = useState<Readonly<Record<VaultSide, number>>>({ left: clamp(defaultLeftWidth), right: clamp(defaultRightWidth) })
    const shown: Readonly<Record<VaultSide, boolean>> = { left: left !== undefined && (isLeftOpen ?? ownOpen.left), right: right !== undefined && (isRightOpen ?? ownOpen.right) }
    const toggle = (side: VaultSide): void => {
        if (phone) {
            setSheet(sheet === side ? null : side)
            return
        }
        const next = !shown[side]
        if ((side === "left" ? isLeftOpen : isRightOpen) === undefined) setOwnOpen((now) => ({ ...now, [side]: next }))
        onSideOpenChange?.(side, next)
    }
    const setWidth = (side: VaultSide) => (width: number) => setWidths((now) => ({ ...now, [side]: width }))
    const settle = (side: VaultSide) => (width: number) => onWidthChange?.(side, width)
    const style = { "--starci-vault-left": `${String(widths.left)}px`, "--starci-vault-right": `${String(widths.right)}px` } as Record<string, string>

    return (
        <div
            className="starci-core-vault-frame"
            data-tier="frame"
            data-component="VaultFrame"
            data-contract="A11Y-2 OVERFLOW-3 RESPONSIVE-1"
            data-phone={phone ? "true" : "false"}
            data-left={shown.left && !phone ? "open" : "closed"}
            data-right={shown.right && !phone ? "open" : "closed"}
            data-ribbon={ribbon === undefined || phone ? "none" : "shown"}
            data-status={status === undefined ? "none" : "shown"}
            style={style}
            {...(label === undefined ? {} : { role: "region", "aria-label": label })}
        >
            {ribbon === undefined || phone ? null : <div className="starci-core-vault-ribbon">{ribbon}</div>}
            {!phone && shown.left ? (
                <>
                    <aside className="starci-core-vault-pane" data-pane="left" aria-label={leftLabel}>
                        <Stand isInVaultPane>{left}</Stand>
                    </aside>
                    <ResizeHandle side="left" label={leftLabel} width={widths.left} onWidth={setWidth("left")} onSettle={settle("left")} />
                </>
            ) : null}
            <div className="starci-core-vault-center">
                <div className="starci-core-vault-head">
                    {left === undefined && (ribbon === undefined || !phone) ? null : (
                        <IconButton
                            variant="link"
                            source={TablerLayoutSidebar}
                            label={leftLabel}
                            isActive={phone ? sheet === "left" : shown.left}
                            aria-expanded={phone ? sheet === "left" : shown.left}
                            onPress={() => toggle("left")}
                        />
                    )}
                    <div className="starci-core-vault-head-main">{centerHead}</div>
                    {right === undefined ? null : (
                        <IconButton
                            variant="link"
                            source={TablerLayoutSidebarRight}
                            label={rightLabel}
                            isActive={phone ? sheet === "right" : shown.right}
                            aria-expanded={phone ? sheet === "right" : shown.right}
                            onPress={() => toggle("right")}
                        />
                    )}
                </div>
                <main className="starci-core-vault-main">{center}</main>
            </div>
            {!phone && shown.right ? (
                <>
                    <ResizeHandle side="right" label={rightLabel} width={widths.right} onWidth={setWidth("right")} onSettle={settle("right")} />
                    <aside className="starci-core-vault-pane" data-pane="right" aria-label={rightLabel}>
                        <Stand isInVaultPane>{right}</Stand>
                    </aside>
                </>
            ) : null}
            {status === undefined ? null : <div className="starci-core-vault-status">{status}</div>}
            {phone ? (
                <>
                    <Drawer title={leftLabel} placement="left" bodyInset="none" isOpen={sheet === "left"} onOpenChange={(isOpen) => setSheet(isOpen ? "left" : null)} {...(closeLabel === undefined ? {} : { closeLabel })}>
                        <div className="starci-core-vault-sheet" data-pane="left">
                            {ribbon === undefined ? null : <div className="starci-core-vault-ribbon">{ribbon}</div>}
                            <div className="starci-core-vault-sheet-body">{left}</div>
                        </div>
                    </Drawer>
                    <Drawer title={rightLabel} placement="right" bodyInset="none" isOpen={sheet === "right"} onOpenChange={(isOpen) => setSheet(isOpen ? "right" : null)} {...(closeLabel === undefined ? {} : { closeLabel })}>
                        <div className="starci-core-vault-sheet" data-pane="right">
                            <div className="starci-core-vault-sheet-body">{right}</div>
                        </div>
                    </Drawer>
                </>
            ) : null}
        </div>
    )
}
