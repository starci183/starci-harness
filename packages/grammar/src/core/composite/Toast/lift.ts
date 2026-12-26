"use client"

import { useEffect, useLayoutEffect, useSyncExternalStore, type RefObject } from "react"

/** What a page pins at its foot: the composer or the decisions of a chat, and a `PinnedActionBar`. */
const PINNED_FOOT = ".starci-core-chat-frame-footer, .starci-core-pinned-action-bar"

/** How far the toasts rise from the foot of the window. The rule for a wide window reads it (components-overlays.css); a narrow one sends the toasts under the top bar. */
const LIFT = "--starci-core-toaster-lift"

/** A narrow window, where the toasts stand in one band across it: under the top bar, or along the foot. */
const NARROW_BELOW_PX = 1024
const NARROW = `(max-width: ${String(NARROW_BELOW_PX - 0.02)}px)`

/** What an open `Dialog`, `AlertDialog`, `Drawer` or lightbox lays over the page; the last one in the page is on top. */
const OVERLAY = "[data-grammar-overlay-backdrop]"

const OVERLAY_FOOT = ".starci-core-overlay-footer"

/** The head, with the close button, and the commands of the overlay on top: both stay reachable. */
const overlayEnds = (page: Document): ReadonlyArray<Element> => {
    const top = Array.from(page.querySelectorAll(OVERLAY)).at(-1)
    return top === undefined ? [] : Array.from(top.querySelectorAll(`.starci-core-overlay-header, ${OVERLAY_FOOT}`))
}

const isOverOverlayNow = (): boolean => window.matchMedia?.(NARROW).matches === true && document.querySelector(OVERLAY) !== null

/** Tells when an overlay opens or closes, whether before or after the toasts came, and when the window turns narrow or wide. */
const watchOverlay = (changed: () => void): (() => void) => {
    const mounts = new MutationObserver(changed)
    mounts.observe(document.body, { childList: true, subtree: true })
    const narrow = window.matchMedia?.(NARROW)
    narrow?.addEventListener("change", changed)
    return () => {
        mounts.disconnect()
        narrow?.removeEventListener("change", changed)
    }
}

/** One toast or none takes no more room over an overlay than anywhere: nothing is watched. */
const watchNothing = (): (() => void) => () => undefined

/**
 * Whether an overlay is open on a narrow window. There is no room there for a stack beside its head and its commands: the toaster draws the newest toast
 * alone and counts the others, which come back one by one as it is closed.
 */
export const useOverOverlay = (isNeeded: boolean): boolean => useSyncExternalStore(isNeeded ? watchOverlay : watchNothing, isOverOverlayNow, () => false)

/** What a person presses, or presses Enter in, to do something. */
const PRESSABLE = 'button, [role="button"], a[href], input, textarea, select'

/** The band a toaster stands in because the other one lies on the control just pressed (components-overlays.css). */
const AWAY = "data-grammar-toaster-away"

/** The control pressed last: what a toast answers, and what is pressed again after a refusal. */
let answering: Element | null = null

const remember = (event: Event): void => {
    if (event.type === "keydown" && !["Enter", " "].includes((event as KeyboardEvent).key)) return
    const target = event.target instanceof Element ? event.target.closest(PRESSABLE) : null
    if (target === null || target.closest(".starci-core-toaster") !== null) return
    // Enter in a field of a form is answered by the form's own button
    answering = (event.type === "keydown" && target.matches("input") ? target.closest("form")?.querySelector('[type="submit"]') : null) ?? target
}

/** Notes what is pressed from the moment the toaster is mounted: the press comes before the toast it brings. */
export const usePressedControl = (): void => {
    useEffect(() => {
        const listener = (event: Event) => remember(event)
        document.addEventListener("pointerdown", listener, true)
        document.addEventListener("keydown", listener, true)
        return () => {
            document.removeEventListener("pointerdown", listener, true)
            document.removeEventListener("keydown", listener, true)
        }
    }, [])
}

/** The errors a form shows of itself: what a refusal is about. */
const FIELD_ERRORS = '[data-grammar-field-error], [aria-invalid="true"]'

/** The fields a person types in; the one in focus stays readable. */
const FIELDS = "input, textarea, select"

/** How far a phone's keyboard (or a zoomed view) takes the window's head and foot; the narrow rule moves the toasts by these. */
const HIDDEN_TOP = "--starci-core-toaster-hidden-top"
const HIDDEN_BOTTOM = "--starci-core-toaster-hidden-bottom"

/**
 * On a narrow window a toast stays where it is seen and lies on nothing it answers: inside the part of the window the keyboard leaves, and in the band
 * that covers least of the control just pressed, then of the head and the commands of an open overlay, then of the field in focus and of the form's own errors. Read from the band the page gives it, so it
 * goes back once that band is free.
 */
const stepAside = (toaster: HTMLElement): void => {
    toaster.removeAttribute(AWAY)
    const page = toaster.ownerDocument
    const view = page.defaultView
    if (view?.matchMedia?.(NARROW).matches !== true) return
    const seen = view.visualViewport
    const seenTop = seen?.offsetTop ?? 0
    const seenBottom = seen ? seenTop + seen.height : view.innerHeight
    toaster.style.setProperty(HIDDEN_TOP, `${Math.max(0, seenTop)}px`)
    toaster.style.setProperty(HIDDEN_BOTTOM, `${Math.max(0, view.innerHeight - seenBottom)}px`)
    const focused = page.activeElement?.matches(FIELDS) === true ? page.activeElement : null
    // the pressed control outweighs everything else together, and the head and commands of an overlay the fields
    const kept: ReadonlyArray<readonly [Element | null, number]> = [
        [answering?.isConnected === true ? answering : null, 1000],
        ...overlayEnds(page).map((node) => [node, 10] as const),
        [focused, 1],
        ...Array.from(page.querySelectorAll(FIELD_ERRORS), (node) => [node, 1] as const),
    ]
    const covered = (): number => {
        const box = toaster.getBoundingClientRect()
        return kept.reduce((sum, [node, weight]) => {
            if (node === null) return sum
            const part = node.getBoundingClientRect()
            if (part.left >= box.right || part.right <= box.left) return sum
            const height = Math.min(part.bottom, box.bottom, seenBottom) - Math.max(part.top, box.top, seenTop)
            return sum + Math.max(0, height) * weight
        }, 0)
    }
    const here = covered()
    if (here === 0) return
    toaster.setAttribute(AWAY, toaster.getBoundingClientRect().top < (seenTop + seenBottom) / 2 ? "bottom" : "top")
    if (covered() >= here) toaster.removeAttribute(AWAY)
    standAbove(toaster, overlayEnds(page).find((node) => node.matches(OVERLAY_FOOT)), view.innerHeight)
}

/** An overlay as tall as the window leaves neither band free: where the toasts still lie on its commands, they stand right above them, over its body. */
const standAbove = (toaster: HTMLElement, commands: Element | undefined, height: number): void => {
    if (commands === undefined) return
    const foot = commands.getBoundingClientRect()
    const box = toaster.getBoundingClientRect()
    if (box.bottom <= foot.top || box.top >= foot.bottom) return
    toaster.setAttribute(AWAY, "bottom")
    toaster.style.setProperty(HIDDEN_BOTTOM, `${String(height - foot.top)}px`)
}

/**
 * The lift with which the toasts lie over nothing pinned. Only a foot under their own corner counts: one in a pane beside them, one that ends higher up the
 * page or one that is hidden moves them nowhere.
 */
const liftOver = (toaster: HTMLElement, current: number): number => {
    const box = toaster.getBoundingClientRect()
    const height = toaster.ownerDocument.documentElement.clientHeight
    const gap = height - current - box.bottom
    return Array.from(toaster.ownerDocument.querySelectorAll(PINNED_FOOT))
        .map((foot) => foot.getBoundingClientRect())
        .filter((foot) => foot.height > 0 && foot.left < box.right && foot.right > box.left)
        .sort((one, other) => other.bottom - one.bottom)
        .reduce((lift, foot) => {
            const bottom = height - lift - gap
            return foot.top < bottom && foot.bottom > bottom - box.height ? height - foot.top : lift
        }, 0)
}

/**
 * Keeps the lift of the toasts while there are any: measured before they are painted, and again when they, the window or a foot change size, when the page
 * scrolls and when a part of the page comes or goes (a composer grows with its lines, a chat opens beside a list).
 */
export const useToasterLift = (ref: RefObject<HTMLElement | null>): void => {
    useLayoutEffect(() => {
        const toaster = ref.current
        if (toaster === null) return undefined
        const page = toaster.ownerDocument
        let lift = 0
        let frame = 0
        const measure = () => {
            lift = liftOver(toaster, lift)
            toaster.style.setProperty(LIFT, `${lift}px`)
            stepAside(toaster)
        }
        const later = () => {
            cancelAnimationFrame(frame)
            frame = requestAnimationFrame(measure)
        }
        const sizes = new ResizeObserver(later)
        const watch = () => {
            sizes.disconnect()
            for (const node of [toaster, page.body, ...page.querySelectorAll(PINNED_FOOT)]) sizes.observe(node)
        }
        // an overlay may open after the toasts came, and the page need not change its size for it
        const mounts = new MutationObserver(() => {
            watch()
            later()
        })
        measure()
        watch()
        mounts.observe(page.body, { childList: true, subtree: true })
        window.addEventListener("resize", later)
        page.addEventListener("focusin", later)
        // an overlay is measured where it ends up, not where its entrance starts
        page.addEventListener("animationend", later, true)
        page.addEventListener("transitionend", later, true)
        window.visualViewport?.addEventListener("resize", later)
        window.visualViewport?.addEventListener("scroll", later)
        page.addEventListener("scroll", later, { capture: true, passive: true })
        return () => {
            cancelAnimationFrame(frame)
            sizes.disconnect()
            mounts.disconnect()
            window.removeEventListener("resize", later)
            page.removeEventListener("focusin", later)
            page.removeEventListener("animationend", later, true)
            page.removeEventListener("transitionend", later, true)
            window.visualViewport?.removeEventListener("resize", later)
            window.visualViewport?.removeEventListener("scroll", later)
            page.removeEventListener("scroll", later, { capture: true })
        }
    }, [ref])
}
