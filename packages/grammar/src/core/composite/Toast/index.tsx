"use client"

import { Alert as HeroAlert, Spinner as HeroSpinner } from "@heroui/react"
import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react"
import type { PresentationState } from "../../../common/state.js"
import { GroundScope } from "../../groundContext.js"
import { Button } from "../../leaf/Button/index.js"
import { HeroCheckCircle, HeroExclamationTriangle, HeroInformationCircle, HeroXCircle, type HeroGlyph } from "../../leaf/Icon/heroicons.js"
import { IconButton } from "../../leaf/IconButton/index.js"
import type { NoChildren } from "../../tier.js"

export type ToastAction = {
    readonly label: string
    readonly onAction: () => void
}

export type ToastOptions = {
    /** One line that says the result ("Đã lưu", "Nhà cung cấp từ chối thao tác này."). */
    readonly title: string
    /** At most one line under the title: the reason or the next step. Drawn on one line, cut with an ellipsis. */
    readonly description?: string
    /** A quiet fact joined to the description after a middle dot (a duration, a time). */
    readonly meta?: string
    /**
     * Render-neutral meaning, which picks the kind: `negative` an error, `affirmative` a success, `cautionary` a warning, and `informative`,
     * `neutral` and `unavailable` an info toast; `pending` draws a spinner. `negative` is announced assertively; everything else politely.
     */
    readonly tone?: PresentationState
    /** At most one action, the bordered button. */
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
    readonly add: (options: ToastOptions) => string
    /** Merge options into a toast. */
    readonly update: (id: string, options: Partial<ToastOptions>) => void
    /** Turn a toast into another: its options are replaced whole, its id and its place are kept. */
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

/** How long a toast that carries no decision stays. */
export const DEFAULT_TOAST_TIMEOUT = 5000

/** Resolve the effective auto-dismiss delay; `0` means the toast persists. */
export const toastTimeoutFor = (toast: ToastOptions): number => {
    if (toast.timeout !== undefined) return Math.max(0, toast.timeout)
    if (toast.action !== undefined || toast.tone === "negative" || toast.tone === "pending") return 0
    return DEFAULT_TOAST_TIMEOUT
}

/** Create an isolated toast queue (one per app shell, or per test). */
export const createToastQueue = (): ToastQueue => {
    let toasts: readonly ToastRecord[] = []
    let regions: readonly ToastRegion[] = []
    let sequence = 0
    const listeners = new Set<() => void>()
    const emit = () => { for (const listener of listeners) listener() }

    return {
        add: (options) => {
            sequence += 1
            const id = `grammar-toast-${sequence}`
            toasts = [{ ...options, id, version: 0 }, ...toasts]
            emit()
            return id
        },
        update: (id, options) => {
            toasts = toasts.map((toast) => toast.id === id ? { ...toast, ...options, id, version: toast.version + 1 } : toast)
            emit()
        },
        replace: (id, options) => {
            toasts = toasts.map((toast) => toast.id === id ? { ...options, id, version: toast.version + 1 } : toast)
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

/** The shared app-wide queue a `Toaster` reads when no `queue` prop is given. */
export const toastQueue: ToastQueue = createToastQueue()

/** The two grounds a toast stands on: a result (error, success, warning) on its tone's soft pair, an info toast on the white surface. */
const groundOf = (tone: PresentationState): "soft" | "surface" => (
    tone === "negative" || tone === "affirmative" || tone === "cautionary" ? "soft" : "surface"
)

/**
 * THE TOAST MARK: the tone's Heroicons 24 outline glyph at its native size and stroke, bare (no dot, no tile, no plate). A result's mark is its
 * tone's soft foreground, an info toast's the muted colour. Negative is `x-circle`, affirmative `check-circle`, cautionary
 * `exclamation-triangle`, and informative, neutral and unavailable `information-circle`; pending draws the spinner.
 */
const TOAST_GLYPH: Readonly<Record<Exclude<PresentationState, "pending">, HeroGlyph>> = {
    negative: HeroXCircle,
    affirmative: HeroCheckCircle,
    cautionary: HeroExclamationTriangle,
    informative: HeroInformationCircle,
    neutral: HeroInformationCircle,
    unavailable: HeroInformationCircle,
}

const ToastGlyph = ({ tone }: { readonly tone: Exclude<PresentationState, "pending"> }) => {
    const Glyph = TOAST_GLYPH[tone]
    return (
        <span className="starci-core-toast-indicator" aria-hidden="true" data-contract="A11Y-2">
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
 * Four kinds by tone: an error, a success and a warning stand on the tone's soft pair with a film of its ink as the border; an info toast is the
 * white surface with the muted mark. Anatomy: the bare 24px status glyph, a one-line title, at most one description line, at most one
 * bordered action, the close button. Escape dismisses a focused toast. The timer counts only while not paused, and restarts when the toast is
 * updated. Tone is echoed on `data-grammar-tone`, the ground on `data-grammar-toast-ground`.
 * Contract: A11Y-4 (decisions never time out) FOCUS-5 (Escape = close button) BOUNDARY-6 MOTION-2.
 */
const detailOf = (toast: Pick<ToastOptions, "description" | "meta">): string =>
    [toast.description, toast.meta].filter((part): part is string => part !== undefined && part !== "").join(" · ")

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

    return (
        <div
            data-tier="composite"
            data-component="Toast"
            data-grammar-tone={tone}
            data-grammar-toast-ground={groundOf(tone)}
            data-grammar-overlay-surface="toast"
            data-persistent={timeout <= 0 ? "true" : "false"}
            data-contract="A11Y-4 FOCUS-5 BOUNDARY-6 MOTION-2"
            className="starci-core-toast"
            onKeyDown={onKeyDown}
        >
            {tone === "pending" ? (
                <span className="starci-core-toast-indicator" aria-hidden="true" data-contract="A11Y-2">
                    <HeroSpinner role="presentation" aria-hidden="true" size="md" color="current" />
                </span>
            ) : <ToastGlyph tone={tone} />}
            <div className="starci-core-toast-copy">
                <p className="starci-core-toast-title">{toast.title}</p>
                {detail === "" ? null : <p className="starci-core-toast-description">{detail}</p>}
            </div>
            {toast.action === undefined ? null : (
                <span className="starci-core-toast-action" data-grammar-toast-action="true">
                    <GroundScope value={{ kind: "toast" }}>
                        <Button
                            variant="border"
                            onPress={() => {
                                toast.action?.onAction()
                                onDismiss()
                            }}
                        >
                            {toast.action.label}
                        </Button>
                    </GroundScope>
                </span>
            )}
            <IconButton variant="border" label={dismissLabel} onPress={onDismiss} />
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
    /** How many toasts are drawn at once; older ones collapse into the one `moreLabel` row. Default 3. */
    readonly maxVisible?: number
}

/** The region's rank: the first attached `Toaster` of the highest rank draws the queue. */
type RegionRank = { readonly rank: number }

const announcementFor = (toast: ToastRecord) => {
    const detail = detailOf(toast)
    return detail === "" ? toast.title : `${toast.title}. ${detail}`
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
    const toasts = useSyncExternalStore(queue.subscribe, queue.getSnapshot, queue.getSnapshot)
    const isDrawing = useSyncExternalStore(queue.subscribe, () => queue.getRegion() === id, () => false)
    const [isHovered, setIsHovered] = useState(false)
    const [hasFocus, setHasFocus] = useState(false)
    const pageHidden = usePageHidden()
    const [polite, setPolite] = useState("")
    const [assertive, setAssertive] = useState("")
    const announced = useRef(new Map<string, number>())
    const visible = toasts.slice(0, Math.max(1, maxVisible))
    const collapsed = toasts.length - visible.length
    const isPaused = isHovered || hasFocus || pageHidden

    useEffect(() => queue.attach({ id, rank }), [queue, id, rank])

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

    if (!isDrawing) return null

    return (
        <section
            data-tier="composite"
            data-component="Toaster"
            data-placement={placement}
            data-paused={isPaused ? "true" : "false"}
            data-contract="LAYOUT-4"
            aria-label={label}
            className="starci-core-toaster"
            onPointerEnter={() => setIsHovered(true)}
            onPointerLeave={() => setIsHovered(false)}
            onFocus={() => setHasFocus(true)}
            onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHasFocus(false)
            }}
        >
            <span role="status" aria-live="polite" aria-atomic="true" className="starci-core-visually-hidden" data-grammar-toaster-live="polite" data-contract="FEEDBACK-3">{polite}</span>
            <HeroAlert role="alert" aria-live="assertive" aria-atomic="true" className="starci-core-visually-hidden" data-grammar-toaster-live="assertive" data-contract="FEEDBACK-3">{assertive}</HeroAlert>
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
        </section>
    )
}

/**
 * COMPOSITE - `Toaster`: the fixed notification region that renders a toast queue.
 *
 * Mount it inside the app's `GrammarRoot`: it is rendered in place (no portal), so it is always inside the family scope that mounted it. A
 * queue is drawn by ONE region: when several `Toaster`s attach to the same queue, the first `Toaster` draws and the rest
 * render nothing, so a toast never appears twice. At most `maxVisible` toasts are drawn, newest nearest the screen edge (at the bottom for a
 * bottom placement); the rest collapse into one `moreLabel` row. Bottom end on a desktop, the full-width bottom band on a phone.
 * Announcements go through two persistent, visually hidden live regions (polite `role="status"`, assertive `role="alert"`); the visible toasts
 * are a labelled region of ordinary, keyboard-reachable content.
 * Contract: region LAYOUT-4 (fixed); each live region FEEDBACK-3 (one announcement owner per urgency).
 */
export const Toaster = (props: ToasterProps) => <ToastRegionView {...props} rank={1} />
