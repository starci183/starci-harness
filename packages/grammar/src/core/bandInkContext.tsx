"use client"

import { createContext, useContext, type ReactNode } from "react"

/**
 * The full-width band a line of copy stands on (A21, item 9): `callout` (the `--foreground` ground) or `brand` (the `--accent` ground), as a
 * top-level `Section sectionRole` paints it; `null` everywhere else. `Section` provides it around a callout or brand band's content and every
 * surface (`SurfaceNesting`: a card, a dialog, a drawer, a popover) resets it, so a card on a dark band draws its own ink again.
 * `Text` and `Heading` read it, stamp `data-grammar-on-band` on themselves and take the band's own ink in their own CSS sections
 * (contexts/grammar/rule/change/prop.fact and contexts/grammar/rule/change/look.home): no `tone="inverse"` prop exists, the band is the fact.
 */
export type BandInk = "callout" | "brand"

const BandInkContext = createContext<BandInk | null>(null)

/** Supplies the band's ink to the copy inside it; `null` resets it (a surface standing on the band). */
export const BandInkScope = ({ band, children }: { readonly band: BandInk | null; readonly children: ReactNode }) => (
    <BandInkContext.Provider value={band}>{children}</BandInkContext.Provider>
)

/** The band the current copy stands on, or `null`. */
export const useBandInk = (): BandInk | null => useContext(BandInkContext)
