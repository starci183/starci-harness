"use client"

import { useLayoutEffect, useRef } from "react"

/** The lists whose rows end in shared columns. */
const ALIGNED = '.starci-core-section-list[data-grammar-list-trail="aligned"]'
/** What stands around the sections of one column: a pane, an overlay's body, a card. With none, the parent of the list's own section. */
const HOSTS = ".starci-core-pane, .starci-core-overlay-body, .starci-core-surface-card"
/** The end tracks of the list's grid (`common/styles.css`), after its leading and copy tracks: each a custom property the track is at least as wide as. */
const TRACKS = ["--_trail-value", "--_trail-meta", "--_trail-chips", "--_trail-act"] as const
const FIRST_TRACK = 2

const scopeOf = (list: HTMLElement): HTMLElement | null => list.closest<HTMLElement>(HOSTS) ?? list.closest("section")?.parentElement ?? list.parentElement

/** Gives every aligned list of `scope` that stands in `list`'s column (the same start and width) the widest of each end track among them. */
const share = (list: HTMLElement, scope: HTMLElement): void => {
    const box = list.getBoundingClientRect()
    const group = [...scope.querySelectorAll<HTMLElement>(ALIGNED)].filter((other) => {
        const theirs = other.getBoundingClientRect()
        return scopeOf(other) === scope && Math.abs(theirs.left - box.left) < 1 && Math.abs(theirs.width - box.width) < 1
    })
    // Each list's own widths are read first, with nothing held: a track that was widened by a row now gone narrows again.
    for (const each of group) for (const track of TRACKS) each.style.removeProperty(track)
    if (group.length < 2) return
    const sizes = group.map((each) => getComputedStyle(each).gridTemplateColumns.replace(/\[[^\]]*\]/gu, " ").trim().split(/\s+/u).map(Number.parseFloat))
    TRACKS.forEach((track, index) => {
        const widest = Math.max(0, ...sizes.map((size) => size[FIRST_TRACK + index] || 0))
        if (widest > 0) for (const each of group) each.style.setProperty(track, `${String(widest)}px`)
    })
}

/**
 * Sections that stand together in one column share the end columns of their aligned lists, so a list without commands puts its times where the list above puts
 * them. One list's grid cannot ask another's, so the widths are read from the page: after every render and whenever a list changes size.
 */
export const useSharedTrail = <List extends HTMLElement>(isAligned: boolean) => {
    const ref = useRef<List>(null)
    useLayoutEffect(() => {
        const list = ref.current
        const scope = list === null || !isAligned ? null : scopeOf(list)
        if (list !== null && scope !== null) share(list, scope)
    })
    useLayoutEffect(() => {
        const list = ref.current
        const scope = list === null || !isAligned ? null : scopeOf(list)
        if (list === null || scope === null || typeof ResizeObserver === "undefined") return undefined
        const observer = new ResizeObserver(() => share(list, scope))
        observer.observe(list)
        return () => {
            observer.disconnect()
            // A list that leaves takes its widths with it: the ones that stay measure again.
            queueMicrotask(() => {
                const stays = scope.querySelector<HTMLElement>(ALIGNED)
                if (stays !== null) share(stays, scope)
            })
        }
    }, [isAligned])
    return ref
}
