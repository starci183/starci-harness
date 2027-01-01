"use client"

import { ScrollShadow, cn } from "@heroui/react"
import { forwardRef, useCallback, useLayoutEffect, useRef, type ComponentProps } from "react"
import { PlainPressable } from "./PlainPressable.js"
import { Icon } from "./leaf/Icon/index.js"
import { glyphSource } from "./leaf/Icon/glyphs.js"

/** The outline chevron of both directional controls (the vocabulary's `chevron-start`; the next control mirrors it in CSS). */
const ScrollChevron = glyphSource("chevron-start")

type HorizontalScrollFrameProps = ComponentProps<typeof ScrollShadow> & {
    readonly carets?: boolean
    readonly appearance?: "region" | "tabs"
    readonly scrollPreviousLabel: string
    readonly scrollNextLabel: string
}

/**
 * The carets take a gutter from the scroller, so the scroller's own overflow cannot say whether they are needed: the gutter of a caret that stands makes the overflow that
 * keeps it standing. The content is measured against a room no gutter changes: for tabs, whose track may hug them, what the strip's host gives; for a region the frame, which
 * is as wide as its place. `data-scroll-fits` on the frame says the content fits there, and the stylesheet then draws neither caret nor gutter. Measured again whenever the
 * host, the content or one of its tabs changes size (a web font, a new label).
 */
const useContentFit = (enabled: boolean, appearance: "region" | "tabs") => {
    const frameRef = useRef<HTMLDivElement | null>(null)
    useLayoutEffect(() => {
        const frame = frameRef.current
        const scroller = frame?.firstElementChild
        const host = frame?.parentElement
        if (!enabled || frame === null || scroller == null || host == null) return undefined
        const measure = () => {
            const style = getComputedStyle(host)
            const room = appearance === "region" ? frame.clientWidth : host.clientWidth - (Number.parseFloat(style.paddingLeft) || 0) - (Number.parseFloat(style.paddingRight) || 0)
            // Both widths are rounded to a whole pixel, so one pixel is no overflow. A strip not laid out (a hidden panel) has no room to judge.
            if (room > 0) frame.dataset.scrollFits = String(scroller.scrollWidth <= room + 1)
        }
        measure()
        if (typeof ResizeObserver === "undefined") return undefined
        const resizes = new ResizeObserver(measure)
        const watch = () => {
            resizes.disconnect()
            for (const box of [host, frame, scroller, ...scroller.children, ...scroller.querySelectorAll("[role='tab']")]) resizes.observe(box)
        }
        watch()
        // The vendor mounts its tabs after our commit, and an app adds and drops them.
        const mounts = new MutationObserver(watch)
        mounts.observe(scroller, { childList: true, subtree: true })
        return () => { resizes.disconnect(); mounts.disconnect() }
    }, [enabled, appearance])
    return frameRef
}

/** One horizontal scroller, with HeroUI's fading edges and its two bare carets: a glyph of 16 in a gutter beside the content, no button drawn round it. */
export const HorizontalScrollFrame = forwardRef<HTMLDivElement, HorizontalScrollFrameProps>(({
    carets = true,
    appearance = "region",
    scrollPreviousLabel,
    scrollNextLabel,
    className,
    ...props
}, forwardedRef) => {
    const scrollerRef = useRef<HTMLDivElement | null>(null)
    const frameRef = useContentFit(carets, appearance)
    const setRef = useCallback((node: HTMLDivElement | null) => {
        scrollerRef.current = node
        // A caller's ref may answer with its own clean-up, which React then runs when the scroller goes.
        if (typeof forwardedRef === "function") return forwardedRef(node)
        if (forwardedRef !== null) forwardedRef.current = node
        return undefined
    }, [forwardedRef])
    const scrollPage = (direction: number) => {
        const node = scrollerRef.current
        if (node === null) return
        const rtl = getComputedStyle(node).direction === "rtl"
        const maximum = Math.max(0, node.scrollWidth - node.clientWidth)
        const target = node.scrollLeft + direction * node.clientWidth * 0.8 * (rtl ? -1 : 1)
        node.scrollTo({
            left: Math.min(rtl ? 0 : maximum, Math.max(rtl ? -maximum : 0, target)),
            behavior: "smooth",
        })
    }
    const scroller = <ScrollShadow {...props} ref={setRef} orientation="horizontal" className={cn(className, appearance === "tabs" ? "tabs__list-container__scroller" : undefined)} />
    if (!carets) return scroller
    return <div ref={frameRef} className={cn("starci-horizontal-scroll-frame", appearance === "tabs" ? "tabs__list-container" : undefined)} data-scroll-appearance={appearance}>
        {scroller}
        <span className="starci-horizontal-scroll-prev">
            <PlainPressable aria-label={scrollPreviousLabel} onPress={() => scrollPage(-1)}><Icon source={ScrollChevron} usage="control" /></PlainPressable>
        </span>
        <span className="starci-horizontal-scroll-next">
            <PlainPressable aria-label={scrollNextLabel} onPress={() => scrollPage(1)}><Icon source={ScrollChevron} usage="control" /></PlainPressable>
        </span>
    </div>
})

HorizontalScrollFrame.displayName = "HorizontalScrollFrame"
