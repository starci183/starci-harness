"use client"

import { createElement } from "react"
import { useOnTintedGround } from "../../groundContext.js"
import { SkeletonPlaceholder } from "../Skeleton/index.js"
import { getLabelClassName } from "./classNames.js"

/**
 * The document-outline rank a surface's visible name takes. Surfaces default to `3` (a card under
 * a page section's `h2`); a page whose cards sit directly under its `h1` passes `2`, a card nested
 * under a `h3` passes `4`, so the outline never skips a level (axe `heading-order`).
 */
export type SurfaceHeadingLevel = 2 | 3 | 4 | 5 | 6

/** The default rank of a surface name. */
export const DEFAULT_SURFACE_HEADING_LEVEL: SurfaceHeadingLevel = 3

export type LabelProps = {
    /** Unresolved name: the words are laid out unseen under a Skeleton, so the label keeps its ready box. */
    readonly isLoading?: boolean
    readonly id?: string
    readonly children: string
    readonly depth?: "top" | "nested"
    /** A surface branch may promote its visible name into the document outline at any rank. */
    readonly as?: "span" | "h2" | "h3" | "h4" | "h5" | "h6"
}

/**
 * Names a bounded surface region without claiming document-outline heading rank.
 * Use when a part you build names a surface region; not when `Section`, `SurfaceCard` or a field takes `label` itself.
 */
export const Label = ({ id, children, depth = "top", as = "span", isLoading = false }: LabelProps) => {
    const onGround = useOnTintedGround()
    const shared = {
        id,
        className: getLabelClassName(),
        "data-grammar-label": "true",
        "data-component": "Label",
        "data-tier": "leaf",
        "data-grammar-label-depth": depth,
        ...(onGround ? { "data-grammar-on-ground": "" } : {}),
    } as const

    return createElement(as, shared, isLoading ? createElement(SkeletonPlaceholder, null, children) : children)
}
