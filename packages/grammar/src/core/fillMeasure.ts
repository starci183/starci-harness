"use client"

import { useLayoutEffect, useRef, type RefObject } from "react"

/*
 * The one fill measurer (0.64.27: moved from frame/Page so a composite and the loading state may use it; the tier direction lets every
 * tier import a module of the core root, never a frame). Page's FillBox and the page-level states (`usePageStateFill`) use it.
 */

/** What a bar at the bottom edge marks itself with. */
const BOTTOM_CHROME = '[data-grammar-bottom-chrome="true"]'

/**
 * Height of the Grammar chrome pinned to the bottom edge right now (WorkspaceShell's compact navigation,
 * PinnedActionBar mark themselves `data-grammar-bottom-chrome`): the tallest visible fixed or sticky one in the lower half. One that stands inside
 * the box being measured (the footer of a pane) takes its room there already, so it is not counted a second time under the box.
 */
export const bottomChromeHeight = (within?: Element): number => {
    let tallest = 0
    for (const node of Array.from(document.querySelectorAll<HTMLElement>(BOTTOM_CHROME))) {
        if (within?.contains(node) === true) continue
        const rect = node.getBoundingClientRect()
        const position = getComputedStyle(node).position
        if (rect.height > 0 && (position === "fixed" || position === "sticky") && rect.top >= window.innerHeight / 2) tallest = Math.max(tallest, rect.height)
    }
    return Math.round(tallest)
}

/**
 * Height of what stands under a node on its page (quick links after a 404, a search), from the node's bottom to the last block that starts below it, up to the
 * page or the `main` that holds it. Only offsets from the node's own bottom, so the node's height never feeds back into it.
 */
const heightAfter = (node: HTMLElement): number => {
    const bottom = node.getBoundingClientRect().bottom
    let last = bottom
    for (let at: HTMLElement | null = node; at !== null && at !== document.body && !at.matches("main, .starci-core-page, .grammar-common-root"); at = at.parentElement) {
        for (let next = at.nextElementSibling; next !== null; next = next.nextElementSibling) {
            const rect = next.getBoundingClientRect()
            const position = getComputedStyle(next).position
            if (rect.height > 0 && rect.top >= bottom && position !== "fixed" && position !== "absolute") last = Math.max(last, rect.bottom)
        }
    }
    return Math.round(last - bottom)
}

/** Layout effect on the client, plain effect during server rendering (no warning, nothing to measure there). */
const useIsoLayoutEffect = typeof window === "undefined" ? () => {} : useLayoutEffect

/**
 * The one measurer of a fill box, of Page `chrome="bleed"` and `chrome="panes"`: it measures the returned ref's top
 * edge in document coordinates into `--starci-core-fill-top` and any Grammar bottom chrome into
 * `--starci-core-fill-bottom`, and re-measures on window resize, body size changes, any size change of the bands drawn above it
 * (the page header and its tabs settle after the first paint, when the web font arrives, with no change to the body), any size change
 * of a bottom bar (one that is hidden, shown, mounted or removed while the page stands: a chat room takes the phone's foot) and when the
 * fonts are ready. Measuring once would leave the fill top at the height the header had before its font loaded, so two runs of
 * one screen would lay out a few pixels apart. CSS does the rest. A page-level state (`isState`) also measures what stands under it, into
 * `--starci-core-fill-after`.
 */
export const useFillMeasure = (isState = false): RefObject<HTMLDivElement | null> => {
    const ref = useRef<HTMLDivElement>(null)
    useIsoLayoutEffect(() => {
        const node = ref.current
        if (node === null) return undefined
        let frame = 0
        const measure = () => {
            cancelAnimationFrame(frame)
            frame = requestAnimationFrame(() => {
                const top = node.getBoundingClientRect().top + window.scrollY
                node.style.setProperty("--starci-core-fill-top", `${Math.max(0, Math.round(top))}px`)
                node.style.setProperty("--starci-core-fill-bottom", `${bottomChromeHeight(node)}px`)
                if (isState) node.style.setProperty("--starci-core-fill-after", `${heightAfter(node)}px`)
            })
        }
        measure()
        window.addEventListener("resize", measure)
        const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure)
        observer?.observe(document.body)
        // The box itself: one mounted with no box (in a pane a phone shows later) has no top to measure until it is shown, and the body's size may not change then.
        observer?.observe(node)
        for (let band = node.previousElementSibling; band !== null; band = band.previousElementSibling) observer?.observe(band)
        let bars: readonly Element[] = []
        const watchBars = () => {
            const present = Array.from(document.querySelectorAll(BOTTOM_CHROME))
            const removed = bars.filter((bar) => !present.includes(bar))
            for (const bar of removed) observer?.unobserve(bar)
            for (const bar of present) if (!bars.includes(bar)) observer?.observe(bar, { box: "border-box" })
            bars = present
            if (removed.length > 0) measure()
        }
        watchBars()
        const mounts = new MutationObserver(watchBars)
        mounts.observe(document.body, { childList: true, subtree: true })
        void document.fonts?.ready.then(measure)
        return () => {
            cancelAnimationFrame(frame)
            window.removeEventListener("resize", measure)
            observer?.disconnect()
            mounts.disconnect()
        }
    }, [])
    return ref
}

/**
 * The fill of a page-level state (`EmptyNotice scope="page"` and the page `ErrorView`, 0.64.27): the notice's own ref, measured by the
 * one measurer above, so its floor is the viewport height left below its own top, less Grammar bottom chrome and the page's bottom
 * step (components-media.css "A page-level state fills the page body"), and less whatever the page draws under the notice: that stays in view, never pushed under the fold. The notice then spans the page body from under the page header
 * to the viewport bottom and its centred stack sits in the body's middle on both axes, whatever the top bar, the header or the viewport
 * height. Inside a pane the pane owns the height and centres the state, and the CSS drops the floor there, except in a grid stacked on a phone,
 * whose panes grow with their content: the floor then fills the page body the same way, so the state is measured in a pane too.
 */
export const usePageStateFill = (isPageState: boolean): RefObject<HTMLDivElement | null> | undefined => {
    const ref = useFillMeasure(isPageState)
    return isPageState ? ref : undefined
}
