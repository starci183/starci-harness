"use client"

import { useEffect } from "react"
import { usePaneContext } from "../../../paneContext.js"

/**
 * Whether a graph stands in a pane, for the graph to drop its own frame there (the pane is the frame). It also announces itself to the pane as content, so a
 * pane holding only a graph is not reported as one without a section (`PANE_WITHOUT_SECTION`).
 */
export const useGraphInPane = (): boolean => {
    const pane = usePaneContext()
    const register = pane?.register
    useEffect(() => register?.(), [register])
    return pane !== undefined
}
