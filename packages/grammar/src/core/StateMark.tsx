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
 *
 * Contract: STATE-1 (the carrier is chosen from the named state through `treatmentFor`) and A11Y-2
 * (the mark is decorative, so it is always `aria-hidden`; the state's words carry the meaning).
 */
export const StateMark = (props: StateMarkProps) => {
    const treatment = treatmentFor(props.state)
    if (treatment.mark !== "check") return null

    return (
        <span
            aria-hidden="true"
            className="starci-core-state-mark"
            data-contract="STATE-1 A11Y-2"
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
