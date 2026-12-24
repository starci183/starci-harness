"use client"

import { createContext, useContext } from "react"

/**
 * Context provided by every `BentoCell` of a `BentoGrid` (0.64.112: every cell, featured or not).
 *
 * `SurfaceCard` reads `isFeatured`, stamps `data-grammar-in-bento-featured="true"` on itself and owns its featured edge in its own CSS
 * section; a part that moves in a bento tile (`CheckList` with more than three rows slides them as a track, `Meter` rises to its reading)
 * reads the presence of the context, stamps `data-grammar-in-bento` on itself and owns that motion in its own section (contexts/grammar/rule/change/prop.fact and contexts/grammar/rule/change/look.home).
 */
export type BentoContextValue = {
    readonly isFeatured: boolean
}

export const BentoContext = createContext<BentoContextValue | undefined>(undefined)

export const useBentoContext = (): BentoContextValue | undefined => useContext(BentoContext)

/** Whether the caller sits inside a `BentoCell`. */
export const useInBento = (): boolean => useContext(BentoContext) !== undefined
