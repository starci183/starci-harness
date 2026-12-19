"use client"

import { createContext, useContext, type ReactNode } from "react"

/**
 * The framed host surrounding an `Image`:
 * - `mascot`: a `Mascot` box whose cut-out character art sits directly on the page ground (no plate or corner crop).
 * - `link`: a media `Link` whose plate-less image keeps its own box without clipping or rounding.
 * - `bleed`: a bleed tile poster in `SurfaceCard` where the card's own corners clip the image so the image drops its own radius.
 *
 * `Image` reads this context and stamps `data-grammar-in-framed-ground` on itself so its own
 * CSS section owns its look without a parent override or a new look prop.
 */
export type FramedGroundHost = "mascot" | "link" | "bleed"

export const FramedGroundContext = createContext<FramedGroundHost | null>(null)

/** Supplies framed-ground context (`mascot` or `link`) to a child `Image`. */
export const FramedGroundScope = ({
    host,
    children,
}: {
    readonly host: FramedGroundHost
    readonly children: ReactNode
}) => <FramedGroundContext.Provider value={host}>{children}</FramedGroundContext.Provider>

/** Returns the surrounding framed-ground host, or `null` when standalone. */
export const useFramedGround = (): FramedGroundHost | null => useContext(FramedGroundContext)
