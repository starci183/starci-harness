"use client"

import { withRegionLoading } from "../../regionScope.js"
import { Badge } from "../../leaf/Badge/index.js"
import { Skeleton } from "../../leaf/Skeleton/index.js"
import type { NoChildren } from "../../tier.js"

export type PlaceholderSlotMarkProps = NoChildren & {
    readonly kind: "mark"
    /** Placeholder name shown inside the dashed mark frame (e.g. `"Partner logo"`). */
    readonly label: string
    /** Optional example tag rendered as a Grammar Badge (e.g. `"Ví dụ"` / `"Example"`). */
    readonly tag?: string
    readonly isLoading?: boolean
}

export type PlaceholderSlotCardProps = NoChildren & {
    readonly kind: "card"
    /** Required example tag so readers never mistake an unfilled format slot for a real customer story. */
    readonly tag: string
    /** Placeholder source or brand mark label in the card header. */
    readonly eyebrow: string
    /** Optional secondary metadata line (e.g. industry and team size). */
    readonly meta?: string
    /** Primary outcome or format headline. */
    readonly headline: string
    /** Optional brief summary line explaining what the filled card will hold. */
    readonly summary?: string
    /** Optional footer cue (e.g. reading time or format note). */
    readonly footnote?: string
    readonly isLoading?: boolean
}

export type PlaceholderSlotProps = PlaceholderSlotMarkProps | PlaceholderSlotCardProps

/**
 * COMPOSITE - `PlaceholderSlot`: marks an unfilled example slot (a dashed mark frame or a dashed story-card format)
 * with an explicit example badge so readers never mistake it for live customer data.
 */
const PlaceholderSlotInner = (props: PlaceholderSlotProps) => {
    const { kind, isLoading = false } = props
    if (isLoading) {
        return (
            <div
                aria-hidden="true"
                className="starci-core-placeholder-slot"
                data-component="PlaceholderSlot"
                data-grammar-placeholder-kind={kind}
                data-grammar-skeleton="true"
                data-tier="composite"
            >
                <Skeleton shape="text" lines={kind === "card" ? 4 : 1} />
            </div>
        )
    }

    if (props.kind === "mark") {
        return (
            <div
                className="starci-core-placeholder-slot"
                data-component="PlaceholderSlot"
                data-grammar-placeholder-kind="mark"
                data-tier="composite"
            >
                <span className="starci-core-placeholder-slot-label">{props.label}</span>
                {props.tag === undefined ? null : <Badge>{props.tag}</Badge>}
            </div>
        )
    }

    return (
        <article
            className="starci-core-placeholder-slot"
            data-component="PlaceholderSlot"
            data-grammar-placeholder-kind="card"
            data-tier="composite"
        >
            <div className="starci-core-placeholder-slot-head">
                <span className="starci-core-placeholder-slot-eyebrow">{props.eyebrow}</span>
                <Badge>{props.tag}</Badge>
            </div>
            {props.meta === undefined ? null : <p className="starci-core-placeholder-slot-meta">{props.meta}</p>}
            <p className="starci-core-placeholder-slot-headline">{props.headline}</p>
            {props.summary === undefined ? null : <p className="starci-core-placeholder-slot-summary">{props.summary}</p>}
            {props.footnote === undefined ? null : <p className="starci-core-placeholder-slot-footnote">{props.footnote}</p>}
        </article>
    )
}

/**
 * Use when an example slot must be told apart from live data; not when something is empty or loading: `EmptyNotice`, `isLoading`.
 *
 * Marks an unfilled example slot with a dashed boundary and an explicit example badge.
 */
export const PlaceholderSlot = withRegionLoading(PlaceholderSlotInner)
