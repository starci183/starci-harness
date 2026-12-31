"use client"

import { withRegionInert } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"

export type TierScaleKind = "levels" | "ladder"

export type TierScaleItemState = "default" | "current" | "tentative"

/** One ranked level or rung in a `TierScale`. */
export type TierScaleItem = {
    readonly id: string
    /** Short rank or level marker (`"A"`..`"E"`, `"01"`..`"04"`). */
    readonly marker: string
    readonly title: string
    readonly description: string
    /** Semantic status of this rung: `"default"`, `"current"` (active/selected tier), or `"tentative"` (aspirational/non-binding). */
    readonly state?: TierScaleItemState
}

export type TierScaleProps = NoChildren & {
    /** Accessible name for the ordered scale or ladder. */
    readonly label: string
    /** Ordered levels or rungs, first to last. */
    readonly items: readonly TierScaleItem[]
    /**
     * `"levels"` (default): peer levels laid out along a horizontal scale (collapses to vertical on narrow containers).
     * `"ladder"`: cumulative stepped rungs stacked vertically, each stepping in from the one before.
     */
    readonly kind?: TierScaleKind
}

/**
 * COMPOSITE - `TierScale`: an ordered `<ol>` scale of ranked levels (`kind="levels"`) or cumulative stepped rungs
 * (`kind="ladder"`). Each rung carries a marker, title, description, and optional semantic state (`current` or `tentative`).
 */
const TierScaleInner = ({ label, items, kind = "levels" }: TierScaleProps) => (
    <div className="starci-core-tier-scale-container" data-component="TierScale" data-tier="composite" data-grammar-tier-scale-kind={kind}>
        <ol className="starci-core-tier-scale" aria-label={label}>
            {items.map((item, index) => {
                const state = item.state ?? "default"
                return (
                    <li
                        key={item.id}
                        className="starci-core-tier-scale-item"
                        data-grammar-tier-state={state}
                        data-grammar-tier-step={String(Math.min(index, 4))}
                        {...(state === "current" ? { "aria-current": "step" as const } : {})}
                    >
                        <span className="starci-core-tier-scale-marker">{item.marker}</span>
                        <div className="starci-core-tier-scale-body">
                            <p className="starci-core-tier-scale-title">{item.title}</p>
                            <p className="starci-core-tier-scale-description">{item.description}</p>
                        </div>
                    </li>
                )
            })}
        </ol>
    </div>
)

/**
 * Use when ordered levels or stacked layers are a name and a line each, with no amount; not when they are steps to go through: `StepSequence`.
 *
 * Inside a loading region the scale waits inert until its levels resolve.
 */
export const TierScale = withRegionInert(TierScaleInner)
