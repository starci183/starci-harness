"use client"

import { useEffect, useState } from "react"
import { Button as HeroButton } from "@heroui/react"
import { Icon } from "../../leaf/Icon/index.js"
import { glyphSource } from "../../leaf/Icon/glyphs.js"
import { prefersReducedMotion } from "../../motion.js"
import { withRegionInert } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"

export type BackToTopProps = NoChildren & {
    /** The button's accessible name, in the app's words ("Lên đầu trang", "Back to top"). */
    readonly label: string
    /**
     * How far the reader scrolls before the button shows, in px. Left out, one screen (the window's height): it stays hidden over the hero.
     */
    readonly threshold?: number
}

/**
 * The box is the one control size, 40 (DNA-COMMON-ONE-CONTROL-SIZE; owner 2026-12-11, h-grammar-mobile-2: the old 44 box stood taller than every
 * other control on a phone). The svg's viewBox is the same 40, so one user unit is one css pixel.
 */
const BOX = 40
/** The ring's radius on the 40 box: the 2px stroke is kept inside (40 / 2 - 1). Its circumference drives the progress. */
const RING = BOX / 2 - 1
const CIRCUMFERENCE = 2 * Math.PI * RING

/** The page's scroll as 0 to 1 and whether it is past the threshold, read on scroll and resize (one frame at a time). */
const useScrollState = (threshold: number | undefined): { readonly progress: number; readonly shown: boolean } => {
    const [state, setState] = useState({ progress: 0, shown: false })
    useEffect(() => {
        let frame = 0
        const read = (): void => {
            frame = 0
            const root = document.documentElement
            const room = root.scrollHeight - window.innerHeight
            const top = window.scrollY
            const progress = room <= 0 ? 0 : Math.min(1, Math.max(0, top / room))
            const shown = top > (threshold ?? window.innerHeight)
            setState((last) => (Math.abs(last.progress - progress) < 0.002 && last.shown === shown ? last : { progress, shown }))
        }
        const schedule = (): void => {
            if (frame === 0) frame = window.requestAnimationFrame(read)
        }
        read()
        window.addEventListener("scroll", schedule, { passive: true })
        window.addEventListener("resize", schedule)
        return () => {
            window.removeEventListener("scroll", schedule)
            window.removeEventListener("resize", schedule)
            if (frame !== 0) window.cancelAnimationFrame(frame)
        }
    }, [threshold])
    return state
}

/**
 * The floating way back to the top of a long page (owner 2026-12-07, look B): a round 40px button (the one control size) at the bottom end corner, the surface fill, an
 * up-arrow glyph (svg), and ONE ring on its edge (owner 2026-12-08) that is its border and fills in the accent as the reader goes down the page.
 * It shows once the reader is past the first screen and fades in and out; a press scrolls to the top, smoothly unless the reader asked for less
 * motion. Hidden, it leaves the tab order and the accessibility tree. Every colour is a token, so it follows light and dark. Place it once per page.
 */
const BackToTopInner = (props: BackToTopProps) => {
    const { progress, shown } = useScrollState(props.threshold)
    return (
        <div className="starci-core-back-to-top" data-component="BackToTop" data-shown={shown ? "true" : "false"} aria-hidden={shown ? undefined : true} inert={!shown}>
            <svg className="starci-core-back-to-top-ring" viewBox={`0 0 ${BOX} ${BOX}`} aria-hidden="true" focusable="false">
                <circle className="starci-core-back-to-top-track" cx={BOX / 2} cy={BOX / 2} r={RING} />
                <circle
                    className="starci-core-back-to-top-fill"
                    cx={BOX / 2}
                    cy={BOX / 2}
                    r={RING}
                    strokeDasharray={CIRCUMFERENCE}
                    strokeDashoffset={CIRCUMFERENCE * (1 - progress)}
                />
            </svg>
            <HeroButton
                isIconOnly
                aria-label={props.label}
                className="starci-core-back-to-top-button"
                onPress={() => window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" })}
            >
                <Icon source={glyphSource("arrow-up")} />
            </HeroButton>
        </div>
    )
}

export const BackToTop = withRegionInert(BackToTopInner)
