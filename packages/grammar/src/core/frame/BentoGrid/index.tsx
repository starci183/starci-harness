"use client"

import type { ReactNode } from "react"
import { BentoContext, type BentoContextValue } from "../../bentoContext.js"

export { BentoContext, type BentoContextValue } from "../../bentoContext.js"

export type BentoCellSpan = 2 | 3 | 4 | 6

export type BentoGridProps = {
    /** `BentoCell` layout items arranged across the 6-column responsive bento grid. */
    readonly children: ReactNode
    /** Optional accessible name for the list of cells. */
    readonly label?: string
}

export type BentoCellProps = {
    /** A `SurfaceCard` (or other Grammar frame) placed in this grid cell. `BentoCell` draws no card chrome of its own. */
    readonly children: ReactNode
    /**
     * Column span across the 6-column desktop grid (`2` = one third, `3` = half, `4` = two thirds, `6` = full width).
     * Collapses cleanly to 2 columns on tablet and 1 column on narrow containers. Default `2`.
     */
    readonly span?: BentoCellSpan
    /**
     * Whether this cell holds the featured item of the grid. Default `false`.
     * Published via `BentoContext` so a nested `SurfaceCard` owns its featured edge in its own CSS section.
     */
    readonly isFeatured?: boolean
}

const FEATURED_CONTEXT: BentoContextValue = { isFeatured: true }
const PLAIN_CONTEXT: BentoContextValue = { isFeatured: false }

/**
 * Use when one overview mixes unlike blocks of different widths; not when peers weigh the same: `Grid kind="cards"`.
 *
 * FRAME - `BentoGrid`: a 6-column responsive asymmetric layout grid whose `BentoCell` children declare their relative
 * column span (`2 | 3 | 4 | 6`). Collapses to 2 columns on medium containers and 1 column on narrow containers.
 */
export const BentoGrid = ({ children, label }: BentoGridProps) => (
    <div className="starci-core-bento-container" data-component="BentoGrid" data-tier="frame">
        <ul className="starci-core-bento-grid" {...(label === undefined ? {} : { "aria-label": label })}>
            {children}
        </ul>
    </div>
)

/**
 * FRAME - `BentoCell`: layout-only cell inside a `BentoGrid` owning column span and `BentoContext` (zero card chrome); every cell publishes it, so a
 * tile's moving parts (`CheckList`, `Meter`) know they stand in a bento.
 * Wrap a `SurfaceCard` inside `BentoCell`; when `isFeatured` is true, `SurfaceCard` reads `BentoContext` and draws
 * its featured edge in its own CSS section.
 */
export const BentoCell = ({ children, span = 2, isFeatured = false }: BentoCellProps) => (
    <li
        className="starci-core-bento-cell"
        data-component="BentoCell"
        data-tier="frame"
        data-grammar-bento-span={String(span)}
        {...(isFeatured ? { "data-grammar-bento-featured": "true" } : {})}
    >
        <BentoContext.Provider value={isFeatured ? FEATURED_CONTEXT : PLAIN_CONTEXT}>{children}</BentoContext.Provider>
    </li>
)
