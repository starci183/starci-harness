"use client"

import { useEffect, useRef } from "react"

/** The attribute the edge writes on the band: present while content has scrolled under the sticky band. */
const SCROLLED = "data-grammar-page-header-scrolled"

/**
 * THE SCROLL EDGE of the page header band (owner 2026-12-02): the band is sticky and draws its bottom hairline ONLY once content has scrolled under it,
 * so at rest the band and the body share one white ground with no line, and nothing half-cut ever shows above or inside the band.
 *
 * The band is the first child of its `Page`, so at rest its top is the page's top. Once whatever scrolls has moved the page up past the band's sticky
 * offset, the page's top stands above the band's: content is under the band. The edge compares the two on every scroll of any scroller (a capture
 * listener on the document, since the scroller is the app's: the window, a shell's region or a story frame) and on resize, and
 * writes the answer on the band as `data-grammar-page-header-scrolled`. It renders nothing visible and is the client part of the server-safe band.
 */
export const PageHeaderScrollEdge = () => {
    const ref = useRef<HTMLSpanElement>(null)
    useEffect(() => {
        const band = ref.current?.closest<HTMLElement>(".starci-core-page-header")
        const page = band?.parentElement
        if (band === null || band === undefined || page === null || page === undefined) return
        // Scroll events already come at most once per frame; two rect reads and an attribute write only when the answer changes.
        const read = () => {
            // Half a pixel of slack: a sub-pixel layout never reads as scrolled.
            const scrolled = page.getBoundingClientRect().top < band.getBoundingClientRect().top - 0.5
            if (scrolled === band.hasAttribute(SCROLLED)) return
            if (scrolled) band.setAttribute(SCROLLED, "true")
            else band.removeAttribute(SCROLLED)
        }
        read()
        document.addEventListener("scroll", read, { capture: true, passive: true })
        window.addEventListener("resize", read)
        return () => {
            document.removeEventListener("scroll", read, { capture: true })
            window.removeEventListener("resize", read)
            band.removeAttribute(SCROLLED)
        }
    }, [])
    return <span ref={ref} className="starci-core-page-header-edge" aria-hidden="true" hidden />
}
