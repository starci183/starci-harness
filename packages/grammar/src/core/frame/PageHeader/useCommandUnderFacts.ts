"use client"

import { useLayoutEffect, useRef, type RefObject } from "react"

/** Layout effect on the client, nothing during server rendering: there is nothing to measure there. */
const useIsoLayoutEffect = typeof window === "undefined" ? () => {} : useLayoutEffect

const UNDER = "data-grammar-page-header-command"

/**
 * On a phone a lone command stands beside the copy while the title keeps its one line there. When the title would wrap, the copy takes the whole width and the command stands after the
 * facts. CSS cannot tell that a line wrapped, so the row is measured in its beside layout and marked `data-grammar-page-header-command="under"`. Each measure starts from the unmarked row,
 * so measuring again gives the same answer.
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
            // Only the phone's rule for a lone command gives the lead no basis of its own; everywhere else the row wraps by itself.
            if (getComputedStyle(lead).flexBasis !== "0px") return
            const oneLine = Number.parseFloat(getComputedStyle(line.firstElementChild ?? line).lineHeight)
            if (line.getBoundingClientRect().height > oneLine * 1.5) row.setAttribute(UNDER, "under")
        }
        measure()
        if (typeof ResizeObserver === "undefined") return undefined
        const observer = new ResizeObserver(measure)
        for (const node of [row, line, actions]) observer.observe(node)
        return () => observer.disconnect()
    }, [hasActions])
    return ref
}
