"use client"

import { useLayoutEffect, type RefObject } from "react"

/** What a page pins at its foot: the composer or the decisions of a chat, and a `PinnedActionBar`. */
const PINNED_FOOT = ".starci-core-chat-frame-footer, .starci-core-pinned-action-bar"

/** How far the toasts rise from the foot of the window. The rule for a wide window reads it (components-overlays.css); a narrow one sends the toasts under the top bar. */
const LIFT = "--starci-core-toaster-lift"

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
        const mounts = new MutationObserver(watch)
        measure()
        watch()
        mounts.observe(page.body, { childList: true, subtree: true })
        window.addEventListener("resize", later)
        page.addEventListener("scroll", later, { capture: true, passive: true })
        return () => {
            cancelAnimationFrame(frame)
            sizes.disconnect()
            mounts.disconnect()
            window.removeEventListener("resize", later)
            page.removeEventListener("scroll", later, { capture: true })
        }
    }, [ref])
}
