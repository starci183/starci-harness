"use client"

import { useLayoutEffect, useRef, type RefObject } from "react"

/** Layout effect on the client, nothing during server rendering: there is nothing to measure there. */
const useIsoLayoutEffect = typeof window === "undefined" ? () => {} : useLayoutEffect

const UNDER = "data-grammar-page-header-command"

/**
 * On a phone a lone command shares the title's line when both fit. When they do not, it must not come between the title and the facts: it stands after them.
 * CSS cannot tell that a flex line wrapped, so the row is measured in its beside layout and marked `data-grammar-page-header-command="under"`; the
 * stylesheet then sends the command to the end. The mark moves the command only, never a width, so measuring again gives the same answer.
 */
export const useCommandUnderFacts = (hasActions: boolean): RefObject<HTMLDivElement | null> => {
    const ref = useRef<HTMLDivElement>(null)
    useIsoLayoutEffect(() => {
        const row = ref.current
        const lead = row?.querySelector<HTMLElement>(":scope > .starci-core-page-header-lead")
        const line = lead?.querySelector<HTMLElement>(".starci-core-page-header-title-line")
        const actions = row?.querySelector<HTMLElement>(":scope > .starci-core-page-header-actions")
        if (!hasActions || row == null || lead == null || line == null || actions == null) return undefined
        const measure = () => {
            row.removeAttribute(UNDER)
            // Only the shared line dissolves the lead; everywhere else the command already stands beside or under the whole copy.
            if (getComputedStyle(lead).display !== "contents") return
            if (actions.getBoundingClientRect().top >= line.getBoundingClientRect().bottom) row.setAttribute(UNDER, "under")
        }
        measure()
        if (typeof ResizeObserver === "undefined") return undefined
        const observer = new ResizeObserver(measure)
        for (const node of [row, line, actions]) observer.observe(node)
        return () => observer.disconnect()
    }, [hasActions])
    return ref
}
