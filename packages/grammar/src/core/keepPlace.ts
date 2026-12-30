"use client"

import { useCallback, type RefCallback } from "react"

const PLACE_KEY = "starci-grammar-place:"

type Place = { readonly left: number; readonly top: number }

const readPlace = (name: string): Place | null => {
    try {
        const saved: unknown = JSON.parse(window.sessionStorage.getItem(PLACE_KEY + name) ?? "null")
        if (typeof saved !== "object" || saved === null) return null
        const { left, top } = saved as Partial<Place>
        return typeof left === "number" && typeof top === "number" ? { left, top } : null
    } catch {
        return null
    }
}

const writePlace = (name: string, place: Place) => {
    try {
        window.sessionStorage.setItem(PLACE_KEY + name, JSON.stringify(place))
    } catch {
        // A blocked or full store: the place is simply not kept.
    }
}

/** What a person does to scroll by hand: from then on the place is theirs. */
const OWN_MOVES = ["wheel", "touchstart", "pointerdown", "keydown"] as const

/**
 * The ref of a scroll region that keeps its place under `name` for this tab of the browser: it writes the place as the region scrolls and sets it back when a region of that name is drawn
 * again. Rows that arrive later make the region longer, so the place is set again at each growth until it is reached or the person scrolls. Without a name it does nothing.
 */
export const useKeepPlace = (name: string | undefined): RefCallback<HTMLDivElement> => useCallback((node: HTMLDivElement | null) => {
    if (node === null || name === undefined) return undefined
    let wanted = readPlace(name)
    const stopWaiting = () => { wanted = null }
    const settle = () => {
        if (wanted === null) return
        node.scrollTo({ left: wanted.left, top: wanted.top, behavior: "instant" })
        if (Math.abs(node.scrollLeft - wanted.left) <= 1 && Math.abs(node.scrollTop - wanted.top) <= 1) stopWaiting()
    }
    const keep = () => { if (wanted === null) writePlace(name, { left: node.scrollLeft, top: node.scrollTop }) }
    settle()
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(settle)
    for (const child of node.children) sizes?.observe(child)
    node.addEventListener("scroll", keep, { passive: true })
    for (const move of OWN_MOVES) node.addEventListener(move, stopWaiting, { passive: true })
    return () => {
        sizes?.disconnect()
        node.removeEventListener("scroll", keep)
        for (const move of OWN_MOVES) node.removeEventListener(move, stopWaiting)
    }
}, [name])
