import type { ReactNode } from "react"

export type BentoTileSpan = 2 | 3 | 4 | 6

export type BentoGridProps = {
    /** `BentoTile` items arranged across the 6-column responsive bento grid. */
    readonly children: ReactNode
    /** Optional accessible name for the list of tiles. */
    readonly label?: string
}

export type BentoTileProps = {
    /** Content of the tile (composed from Grammar components: media, headings, copy, links, charts). */
    readonly children: ReactNode
    /**
     * Column span across the 6-column desktop grid (`2` = one third, `3` = half, `4` = two thirds, `6` = full width).
     * Collapses cleanly to 2 columns on tablet and 1 column on narrow containers. Default `2`.
     */
    readonly span?: BentoTileSpan
    /** Whether this tile is the featured item of the grid. Default `false`. */
    readonly isFeatured?: boolean
}

/**
 * FRAME - `BentoGrid`: a 6-column responsive asymmetric grid whose `BentoTile` children declare their relative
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
 * FRAME - `BentoTile`: one cell inside a `BentoGrid`, owning its surface edge, corner radius and column span.
 */
export const BentoTile = ({ children, span = 2, isFeatured = false }: BentoTileProps) => (
    <li
        className="starci-core-bento-tile"
        data-component="BentoTile"
        data-tier="frame"
        data-grammar-bento-span={String(span)}
        {...(isFeatured ? { "data-grammar-bento-featured": "true" } : {})}
    >
        {children}
    </li>
)
