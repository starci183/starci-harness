"use client"

import { Alert as HeroAlert, Spinner as HeroSpinner } from "@heroui/react"
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react"
import { useToastRegion } from "react-aria/useToast"
import { createPortal } from "react-dom"
import type { PresentationState } from "../../../common/state.js"
import { GroundScope } from "../../groundContext.js"
import { Button } from "../../leaf/Button/index.js"
import { STATUS_GLYPH } from "../../leaf/Icon/statusGlyph.js"
import { IconButton } from "../../leaf/IconButton/index.js"
import { useOverlayContainer } from "../../overlayScope.js"
import type { NoChildren } from "../../tier.js"
import { useOverOverlay, usePressedControl, useToasterLift } from "./lift.js"
import { toastTimeoutFor } from "./timeout.js"

export type ToastAction = {
    readonly label: string
    readonly onAction: () => void
}

export type ToastOptions = {
    /** One line that says the result ("Đã lưu", "Nhà cung cấp từ chối thao tác này."). */
    readonly title: string
    /** Under the title: the reason or the next step, one short sentence. At most two lines, then an ellipsis. */
    readonly description?: string
    /** A quiet fact joined to the description after a middle dot (a duration, a time). */
    readonly meta?: string
    /**
     * Render-neutral meaning, which picks the kind: `negative` an error, `affirmative` a success, `cautionary` a warning, and `informative`,
     * `neutral` and `unavailable` an info toast; `pending` draws a spinner. `negative` is announced assertively; everything else politely.
     */
    readonly tone?: PresentationState
    /** At most one action, a button under the words. */
    readonly action?: ToastAction
    /**
     * Milliseconds before auto-dismiss; `0` keeps the toast until dismissed. Default: 5000, except an error (`negative`), a `pending` toast
     * and any toast that carries an action, which stay until closed so nobody is timed out of a decision (WCAG 2.2.1). Timers pause while the
     * toaster is hovered or holds focus.
     */
    readonly timeout?: number
}

export type ToastRecord = ToastOptions & {
    readonly id: string
    /** Bumped on every update so timers restart and the announcement repeats. */
    readonly version: number
}

/** A region that can draw a queue; of all regions attached to one queue the highest rank draws (the first attached among equals). */
export type ToastRegion = {
    readonly id: string
    readonly rank: number
}

export type ToastQueue = {
    /**
     * Show a toast; answers its id. One that is still open with the same tone and the same words is renewed instead (it comes to the front, its time starts
     * again, its action is the new one) and its id is answered, so a press that fails again adds no copy. A `pending` toast is never shared: each one is an act
     * of its own.
     */
    readonly add: (options: ToastOptions) => string
    /** Merge options into a toast. */
    readonly update: (id: string, options: Partial<ToastOptions>) => void
    /** Turn a toast into another: its options are replaced whole, its id and its place are kept. One act is one toast: a `pending` one is turned into its result here. */
    readonly replace: (id: string, options: ToastOptions) => void
    readonly dismiss: (id: string) => void
    readonly clear: () => void
    readonly subscribe: (listener: () => void) => () => void
    readonly getSnapshot: () => readonly ToastRecord[]
    /** Attach a drawing region; answers its release. One queue is drawn by one region, so toasts never appear twice. */
    readonly attach: (region: ToastRegion) => () => void
    /** The id of the region that draws this queue now. */
    readonly getRegion: () => string | undefined
}

/** The words under the title: the description and the quiet fact, joined. */
const detailOf = (toast: Pick<ToastOptions, "description" | "meta">): string =>
    [toast.description, toast.meta].filter((part): part is string => part !== undefined && part !== "").join(" · ")

/** Whether two toasts say the same thing to the reader. Two `pending` ones never do: each waits for the result of its own act. */
const isSameMessage = (one: ToastOptions, other: ToastOptions): boolean =>
    one.tone !== "pending" && (one.tone ?? "neutral") === (other.tone ?? "neutral") && one.title === other.title && detailOf(one) === detailOf(other)

/** The queue without the copies of what one of its toasts says now. */
const withoutCopies = (toasts: readonly ToastRecord[], id: string): readonly ToastRecord[] => {
    const kept = toasts.find((toast) => toast.id === id)
    return kept === undefined ? toasts : toasts.filter((toast) => toast === kept || !isSameMessage(toast, kept))
}

/** Create an isolated toast queue (one per app shell, or per test). Client code only: the toaster in the browser subscribes to it. */
export const createToastQueue = (): ToastQueue => {
    let toasts: readonly ToastRecord[] = []
    let regions: readonly ToastRegion[] = []
    let sequence = 0
    const listeners = new Set<() => void>()
    const emit = () => { for (const listener of listeners) listener() }

    return {
        add: (options) => {
            const open = toasts.find((toast) => isSameMessage(toast, options))
            if (open !== undefined) {
                toasts = [{ ...options, id: open.id, version: open.version + 1 }, ...toasts.filter((toast) => toast !== open)]
                emit()
                return open.id
            }
            sequence += 1
            const id = `grammar-toast-${sequence}`
            toasts = [{ ...options, id, version: 0 }, ...toasts]
            emit()
            return id
        },
        update: (id, options) => {
            toasts = withoutCopies(toasts.map((toast) => toast.id === id ? { ...toast, ...options, id, version: toast.version + 1 } : toast), id)
            emit()
        },
        replace: (id, options) => {
            toasts = withoutCopies(toasts.map((toast) => toast.id === id ? { ...options, id, version: toast.version + 1 } : toast), id)
            emit()
        },
        dismiss: (id) => {
            const next = toasts.filter((toast) => toast.id !== id)
            if (next.length === toasts.length) return
            toasts = next
            emit()
        },
        clear: () => {
            if (toasts.length === 0) return
            toasts = []
            emit()
        },
        subscribe: (listener) => {
            listeners.add(listener)
            return () => { listeners.delete(listener) }
        },
        getSnapshot: () => toasts,
        attach: (region) => {
            regions = [...regions, region]
            emit()
            return () => {
                regions = regions.filter((attached) => attached !== region)
                emit()
            }
        },
        getRegion: () => regions.reduce<ToastRegion | undefined>((best, region) => (best === undefined || region.rank > best.rank ? region : best), undefined)?.id,
    }
}

/** The shared app-wide queue a `Toaster` reads when no `queue` prop is given. Client code only: a server would hold a queue nobody sees. */
export const toastQueue: ToastQueue = createToastQueue()

/** The two grounds a toast stands on: a result (error, success, warning) on its tone's soft pair, an info toast on the white surface. */
const groundOf = (tone: PresentationState): "soft" | "surface" => (
    tone === "negative" || tone === "affirmative" || tone === "cautionary" ? "soft" : "surface"
)

/** THE TOAST MARK: the tone's `STATUS_GLYPH`, as an `Alert` draws it, bare (no dot, no tile, no plate). */
const ToastGlyph = ({ tone }: { readonly tone: Exclude<PresentationState, "pending"> }) => {
    const Glyph = STATUS_GLYPH[tone]
    return (
        <span className="starci-core-toast-indicator" aria-hidden="true">
            <Glyph aria-hidden="true" width={24} height={24} className="starci-core-toast-glyph" data-grammar-toast-glyph={tone} />
        </span>
    )
}

export type ToastProps = NoChildren & {
    readonly toast: ToastRecord
    /** The close button's name (the app resolves the words). */
    readonly dismissLabel: string
    readonly onDismiss: () => void
    /** Timers stop while paused (the toaster is hovered or focused, or the page is hidden). */
    readonly isPaused?: boolean
}

/**
 * COMPOSITE - `Toast`: one transient notification, rendered by `Toaster`.
 *
 * Four kinds by tone: an error, a success and a warning, and an info toast. Anatomy: the status mark, the title with at most two lines of
 * description under it, the close button, a bare X, at the end; the mark and the X stand level with the first line of the title. At most one action,
 * under the words, at their start. Escape dismisses a focused toast. The timer counts only while not paused, and restarts when the toast is
 * updated. Tone is echoed on `data-grammar-tone`, the ground on `data-grammar-toast-ground`.
 *
 * It is a non-modal `alertdialog` that can take the focus, as React Aria's `useToast` makes it: `useToastRegion` finds the toasts by that role to move
 * the focus on when one goes.
 */
export const Toast = ({ toast, dismissLabel, onDismiss, isPaused = false }: ToastProps) => {
    const tone = toast.tone ?? "neutral"
    const timeout = toastTimeoutFor(toast)
    const remaining = useRef(timeout)
    const seenVersion = useRef(toast.version)
    const dismissRef = useRef(onDismiss)
    dismissRef.current = onDismiss

    useEffect(() => {
        if (seenVersion.current !== toast.version) {
            seenVersion.current = toast.version
            remaining.current = timeout
        }
        if (isPaused || timeout <= 0) return
        const startedAt = Date.now()
        const handle = setTimeout(() => dismissRef.current(), Math.max(0, remaining.current))
        return () => {
            clearTimeout(handle)
            remaining.current -= Date.now() - startedAt
        }
    }, [isPaused, timeout, toast.version])

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key !== "Escape") return
        event.stopPropagation()
        onDismiss()
    }

    const detail = detailOf(toast)
    const titleId = useId()
    const detailId = useId()

    return (
        <div
            role="alertdialog"
            aria-modal="false"
            aria-labelledby={titleId}
            {...(detail === "" ? {} : { "aria-describedby": detailId })}
            tabIndex={0}
            data-tier="composite"
            data-component="Toast"
            data-grammar-tone={tone}
            data-grammar-toast-ground={groundOf(tone)}
            data-grammar-overlay-surface="toast"
            data-persistent={timeout <= 0 ? "true" : "false"}
            className="starci-core-toast"
            onKeyDown={onKeyDown}
        >
            {tone === "pending" ? (
                <span className="starci-core-toast-indicator" aria-hidden="true">
                    <HeroSpinner role="presentation" aria-hidden="true" size="md" color="current" />
                </span>
            ) : <ToastGlyph tone={tone} />}
            <div className="starci-core-toast-copy">
                <p id={titleId} className="starci-core-toast-title">{toast.title}</p>
                {detail === "" ? null : <p id={detailId} className="starci-core-toast-description">{detail}</p>}
            </div>
            <GroundScope value={{ kind: "toast" }}>
                {toast.action === undefined ? null : (
                    <span className="starci-core-toast-action" data-grammar-toast-action="true">
                        <Button
                            variant="border"
                            onPress={() => {
                                toast.action?.onAction()
                                onDismiss()
                            }}
                        >
                            {toast.action.label}
                        </Button>
                    </span>
                )}
                <IconButton variant="link" label={dismissLabel} onPress={onDismiss} />
            </GroundScope>
        </div>
    )
}

export type ToasterPlacement = "top-start" | "top" | "top-end" | "bottom-start" | "bottom" | "bottom-end"

export type ToasterProps = {
    /** Landmark name for the notification region (the app resolves the words). */
    readonly label: string
    /** Name for every toast's close button. */
    readonly dismissLabel: string
    /** The words of the row that stands for the toasts beyond `maxVisible` ("+2 thông báo"). Default: `+N`. */
    readonly moreLabel?: (count: number) => string
    readonly queue?: ToastQueue
    /** Default `bottom-end`; on a phone every placement is the full-width bottom or top band. */
    readonly placement?: ToasterPlacement
    /** How many toasts are drawn at once; older ones collapse into the one `moreLabel` row. Default 3; one, on a narrow window with an overlay open. */
    readonly maxVisible?: number
}

/** The region's rank: the first attached `Toaster` of the highest rank draws the queue. */
type RegionRank = { readonly rank: number }

/** What a live region says, and the key of its text node: the same words said again are a new node, so they are read again. */
type Announcement = { readonly key: string; readonly text: string }

const SILENT: Announcement = { key: "", text: "" }

const announcementFor = (toast: ToastRecord): Announcement => {
    const detail = detailOf(toast)
    return { key: `${toast.id}-${toast.version}`, text: detail === "" ? toast.title : `${toast.title}. ${detail}` }
}

const usePageHidden = () => {
    const [hidden, setHidden] = useState(false)
    useEffect(() => {
        const update = () => setHidden(document.visibilityState === "hidden")
        update()
        document.addEventListener("visibilitychange", update)
        return () => document.removeEventListener("visibilitychange", update)
    }, [])
    return hidden
}

const defaultMoreLabel = (count: number) => `+${count}`

type ToastStackProps = {
    readonly label: string
    readonly dismissLabel: string
    readonly moreLabel: (count: number) => string
    readonly queue: ToastQueue
    readonly placement: ToasterPlacement
    readonly visible: readonly ToastRecord[]
    readonly collapsed: number
}

/**
 * The toasts on the screen, mounted only while there are any. React Aria's `useToastRegion` gives the region its keyboard and its layer: F6 moves into
 * it, the focus moves on when a toast goes and back to where it was when the last one does, an open modal neither hides it nor closes when it is pressed.
 */
const ToastStack = ({ label, dismissLabel, moreLabel, queue, placement, visible, collapsed }: ToastStackProps) => {
    const ref = useRef<HTMLDivElement>(null)
    const [isHeld, setHeld] = useState(false)
    const pageHidden = usePageHidden()
    const isPaused = isHeld || pageHidden
    const state = useMemo(() => ({
        visibleToasts: visible.map((toast) => ({ key: toast.id, content: toast })),
        add: queue.add,
        close: queue.dismiss,
        pauseAll: () => setHeld(true),
        resumeAll: () => setHeld(false),
    }), [visible, queue])
    const { regionProps } = useToastRegion({ "aria-label": label }, state, ref)
    useToasterLift(ref)

    return (
        <div
            {...regionProps}
            ref={ref}
            data-tier="composite"
            data-component="Toaster"
            data-placement={placement}
            data-paused={isPaused ? "true" : "false"}
            className="starci-core-toaster"
        >
            <ol className="starci-core-toaster-list">
                {visible.map((toast) => (
                    <li key={toast.id} className="starci-core-toaster-item">
                        <Toast toast={toast} dismissLabel={dismissLabel} isPaused={isPaused} onDismiss={() => queue.dismiss(toast.id)} />
                    </li>
                ))}
                {collapsed > 0 ? (
                    <li className="starci-core-toaster-item starci-core-toaster-more" data-grammar-toaster-more={collapsed}>{moreLabel(collapsed)}</li>
                ) : null}
            </ol>
        </div>
    )
}

/** The drawing region of `Toaster`: attaches to the queue and draws only while it is the queue's region. */
export const ToastRegionView = ({
    label,
    dismissLabel,
    moreLabel = defaultMoreLabel,
    queue = toastQueue,
    placement = "bottom-end",
    maxVisible = 3,
    rank,
}: ToasterProps & RegionRank) => {
    const id = useId()
    const { anchor, container } = useOverlayContainer("Toaster")
    const toasts = useSyncExternalStore(queue.subscribe, queue.getSnapshot, queue.getSnapshot)
    const isDrawing = useSyncExternalStore(queue.subscribe, () => queue.getRegion() === id, () => false)
    const [polite, setPolite] = useState(SILENT)
    const [assertive, setAssertive] = useState(SILENT)
    const announced = useRef(new Map<string, number>())
    const isOverOverlay = useOverOverlay(toasts.length > 1)
    const visible = useMemo(() => toasts.slice(0, isOverOverlay ? 1 : Math.max(1, maxVisible)), [toasts, maxVisible, isOverOverlay])

    useEffect(() => queue.attach({ id, rank }), [queue, id, rank])
    usePressedControl()

    useEffect(() => {
        if (!isDrawing) return
        const seen = announced.current
        for (const toast of [...visible].reverse()) {
            if (seen.get(toast.id) === toast.version) continue
            seen.set(toast.id, toast.version)
            if (toast.tone === "negative") setAssertive(announcementFor(toast))
            else setPolite(announcementFor(toast))
        }
        for (const seenId of seen.keys()) if (!toasts.some((toast) => toast.id === seenId)) seen.delete(seenId)
    })

    return (
        <>
            {anchor}
            {isDrawing && container !== null ? createPortal(
                <>
                    <span role="status" aria-live="polite" aria-atomic="true" className="starci-core-visually-hidden" data-live-announcer="true" data-grammar-toaster-live="polite"><span key={polite.key}>{polite.text}</span></span>
                    <HeroAlert role="alert" aria-live="assertive" aria-atomic="true" className="starci-core-visually-hidden" data-live-announcer="true" data-grammar-toaster-live="assertive"><span key={assertive.key}>{assertive.text}</span></HeroAlert>
                    {visible.length === 0 ? null : (
                        <ToastStack label={label} dismissLabel={dismissLabel} moreLabel={moreLabel} queue={queue} placement={placement} visible={visible} collapsed={toasts.length - visible.length} />
                    )}
                </>,
                container,
            ) : null}
        </>
    )
}

/**
 * Use when mounted once, to draw the shared `toastQueue`; not per page or per form.
 *
 * COMPOSITE - `Toaster`: the fixed notification region that renders a toast queue.
 *
 * Mount it once inside the app's `GrammarRoot`; wherever that is, it renders into that root, as every overlay does. A
 * queue is drawn by ONE region: when several `Toaster`s attach to the same queue, the first `Toaster` draws and the rest
 * render nothing, so a toast never appears twice. At most `maxVisible` toasts are drawn, newest nearest the screen edge (at the bottom for a
 * bottom placement); the rest collapse into one `moreLabel` row. On a narrow window with an overlay open only the newest is drawn and the others are
 * counted in that row, so the overlay's head and commands keep their room. Bottom end on a desktop, the full-width bottom band on a phone; out of the way of the
 * commands of an open overlay and of whatever a page pins at its foot.
 * Announcements go through two persistent, visually hidden live regions (polite `role="status"`, assertive `role="alert"`). They and the toasts are React
 * Aria's top layer: with a `Dialog`, an `AlertDialog` or a `Drawer` open they are announced and pressed as ever, and no press on them closes it. F6 moves
 * into the toasts from anywhere, an open dialog included; Tab goes through them, Escape dismisses the one in focus.
 */
export const Toaster = (props: ToasterProps) => <ToastRegionView {...props} rank={1} />
