"use client"

import { createContext, useContext } from "react"

/**
 * Context provided by `BentoCell` when a cell is the featured item of a `BentoGrid`.
 *
 * `SurfaceCard` reads this context, stamps `data-grammar-in-bento-featured="true"` on itself,
 * and owns its featured edge in `SurfaceCard`'s own CSS section (contributing.md Laws 2 and 7).
 */
export type BentoContextValue = {
    readonly isFeatured: boolean
}

export const BentoContext = createContext<BentoContextValue | undefined>(undefined)

export const useBentoContext = (): BentoContextValue | undefined => useContext(BentoContext)
