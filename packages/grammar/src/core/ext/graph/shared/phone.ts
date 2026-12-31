"use client"

import { useEffect, useState } from "react"

/** The width (px) under which a graph is laid out top-down so it fits a phone width: the Grammar's 30rem phone step. */
export const PHONE_LAYOUT_WIDTH = 480

const QUERY = `(max-width: ${String(PHONE_LAYOUT_WIDTH - 0.02)}px)`

/** Whether the screen is narrower than `PHONE_LAYOUT_WIDTH` now (false with no `matchMedia`). */
export const isPhoneScreen = (): boolean => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(QUERY).matches

/** The direction a graph is laid out in on this screen: top-down under `PHONE_LAYOUT_WIDTH`, else the one the app asked for. */
export const useLayoutDirection = <D extends string>(asked: D, down: D): D => {
    const [isPhone, setPhone] = useState(false)
    useEffect(() => {
        if (typeof window === "undefined" || typeof window.matchMedia !== "function") return
        const media = window.matchMedia(QUERY)
        const update = (): void => {
            setPhone(media.matches)
        }
        update()
        media.addEventListener("change", update)
        return () => {
            media.removeEventListener("change", update)
        }
    }, [])
    return isPhone ? down : asked
}

/** The least zoom the first view of a graph opens at on a phone: under it the words cannot be read, so the graph is panned from its focus instead. */
export const PHONE_LEAST_OPEN = 0.85

/** The room a graph keeps on either side of a phone's screen, in px. */
const PHONE_INSET = 16

/**
 * The room across a step graph has on this screen, for `layoutSteps` (`across`): a phone's width less its insets, so its cards read at their real size and the
 * page scrolls down; undefined on a wider screen, where the graph takes the width it needs.
 */
export const useStepsAcross = (): number | undefined => {
    const [across, setAcross] = useState<number | undefined>(undefined)
    useEffect(() => {
        const update = (): void => {
            setAcross(isPhoneScreen() ? window.innerWidth - 2 * PHONE_INSET : undefined)
        }
        update()
        window.addEventListener("resize", update)
        return () => {
            window.removeEventListener("resize", update)
        }
    }, [])
    return across
}
