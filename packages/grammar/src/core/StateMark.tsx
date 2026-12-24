"use client"

import { IconTile } from "./leaf/IconTile/index.js"
import { MarkerContext } from "./markerContext.js"
import type { PresentationState } from "./state.js"
import { treatmentFor } from "./state.js"

/** Props for the neutral state mark. */
export type StateMarkProps = {
    readonly state: PresentationState
}

/**
 * Draw the check mark used by successful neutral states by composing `IconTile` inside `MarkerContext` (A13-02).
 */
export const StateMark = (props: StateMarkProps) => {
    const treatment = treatmentFor(props.state)
    if (treatment.mark !== "check") return null

    return (
        <span
            aria-hidden="true"
            className="starci-core-state-mark"
            data-grammar-state-mark="check"
            data-component="StateMark"
            data-tier="leaf"
        >
            <MarkerContext.Provider value="state">
                <IconTile state="done" size="item" />
            </MarkerContext.Provider>
        </span>
    )
}
