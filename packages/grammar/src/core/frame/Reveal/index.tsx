"use client"

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { prefersReducedMotion, supportsViewTimeline } from "../../motion.js"

/** `rise`: the wrapped region fades up as one piece. `stagger`: each direct child fades up in turn, the next a beat after the one before. */
export type RevealKind = "rise" | "stagger"

/**
 * How far into the viewport the region has come when its rise is done (0.64.80): a length from the viewport's bottom edge, `10vh`, `80px` or `15%`. The rise starts when the
 * region's top edge touches the bottom of the viewport and ends at this distance, so a small value is a quick, early rise ("finish by 10vh") for a band that is mostly on screen
 * as it arrives. Omitted, the rise runs over its own default range.
 */
export type RevealFinish = `${number}vh` | `${number}px` | `${number}%`

export type RevealProps = {
    /** The section or the grid that rises when it enters the viewport. With `kind="stagger"` its direct children are the pieces that follow one another. */
    readonly children: ReactNode
    /** Default `rise`. */
    readonly kind?: RevealKind
    /** The entry range of the rise (`RevealFinish`): it starts as the region enters and finishes by this distance. */
    readonly finishBy?: RevealFinish
}

type RevealState = "idle" | "pending" | "in"

/**
 * Use when a section of a public page below the first screen rises once; not on the first screen or in a console.
 *
 * Fades a region up as it scrolls into view (0.47.3). Where the browser has scroll-driven animations (`animation-timeline: view()`) the stylesheet does
 * it alone, with no script. Elsewhere a small observer marks the region `pending` only when it starts below the fold, and `in` as it arrives. The content is
 * visible by default: the server render and the first client render draw it in place, so a page whose script never runs shows everything. Under
 * reduced motion nothing slides and nothing is hidden.
 */
export const Reveal = ({ children, kind = "rise", finishBy }: RevealProps) => {
    const ref = useRef<HTMLDivElement>(null)
    const [state, setState] = useState<RevealState>("idle")
    useEffect(() => {
        const node = ref.current
        if (node === null || supportsViewTimeline() || prefersReducedMotion() || typeof IntersectionObserver === "undefined") return undefined
        // Already on screen, or scrolled past: it stays as drawn; only a region still below the fold waits to rise.
        if (node.getBoundingClientRect().top < window.innerHeight) return undefined
        setState("pending")
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                setState("in")
                observer.disconnect()
            }
        }, { rootMargin: `0px 0px -${finishBy === undefined ? "10%" : finishBy.replace(/vh$/, "%")} 0px` })
        observer.observe(node)
        return () => {
            observer.disconnect()
        }
    }, [finishBy])
    return (
        <div
            ref={ref}
            data-tier="frame"
            data-component="Reveal"
            className="starci-core-reveal"
            data-grammar-reveal-kind={kind}
            data-grammar-reveal-state={state}
            {...(finishBy === undefined ? {} : { "data-grammar-reveal-finish": "true", style: { "--grammar-reveal-finish": finishBy } as CSSProperties })}
        >
            {children}
        </div>
    )
}
