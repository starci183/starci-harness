"use client"

import { HiddenSkeleton, withRegionLoading } from "../../regionScope.js"
import type { LabelChild } from "../../tier.js"

/**
 * The ground an Eyebrow stands on: `"default"` (the page or surface ground) or `"brand"` (a dark brand band
 * where foreground ink uses the brand soft tint). States a fact about the place, never a look.
 */
export type EyebrowGround = "default" | "brand"

export type EyebrowProps = LabelChild & {
    /** Ground the eyebrow sits on. Default `"default"`. */
    readonly ground?: EyebrowGround
    /** Unresolved label (STATE-8): keeps the pill box under a shimmer; inherits a loading region. */
    readonly isLoading?: boolean
}

/**
 * LEAF - `Eyebrow`: a short topic or category pill standing above a heading, led by a brand dot.
 * Takes text only (`LabelChild`), accepts no `className`, `style`, or look props, and honours
 * `isLoading` via `withRegionLoading` (skeleton parity).
 */
const EyebrowInner = ({ children, ground = "default", isLoading = false }: EyebrowProps) => {
    const pill = (
        <p
            data-tier="leaf"
            data-component="Eyebrow"
            data-contract="TYPE-1"
            data-grammar-eyebrow-ground={ground}
            data-loading={isLoading ? "true" : "false"}
            className="starci-core-eyebrow"
        >
            <span className="starci-core-eyebrow-dot" aria-hidden="true" />
            <span className="starci-core-eyebrow-label">{children}</span>
        </p>
    )
    return isLoading ? <HiddenSkeleton>{pill}</HiddenSkeleton> : pill
}

export const Eyebrow = withRegionLoading(EyebrowInner)
