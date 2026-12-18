"use client"

import { createContext } from "react"

/**
 * Tile size provided by a numbered-step host (such as `StepSequence`) so `IconTile` with `step`
 * adapts to its container's place role (`item`, `row`, or `head`) without a look prop on the host.
 */
export const StepHostContext = createContext<"item" | "row" | "head" | undefined>(undefined)
