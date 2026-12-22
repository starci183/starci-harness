"use client"

import { useIsLoading } from "../../../core/regionScope.js"
import { Road } from "./Road.js"
import { Strip } from "./Strip.js"
import type { JourneyProps } from "./types.js"

export type { JourneyKind, JourneyLabels, JourneyProps, JourneyTone } from "./types.js"

/**
 * COMPOSITE - `Journey` (Offset Pop only; Core's `Stepper` holds this job elsewhere): where the reader is in an order, a sign-up, an
 * assistant's steps or a learning path, and what to do now. `kind="road"` draws the path: stamps behind, the pawn on the current stop,
 * whose words stand in a speech card with the one action. `kind="strip"` is the same flow inside a card: one tile per stop, or the
 * count and the current name when the tiles would not fit. It takes `StepperStep`s; the state of each is Stepper's (`stepStateFor`).
 * `tone="plain"` is for money: the pawn only stands. The current stop carries `aria-current="step"`, and every state is words too.
 */
export const Journey = (props: JourneyProps) => {
    const isLoading = useIsLoading(props.isLoading)
    const Drawn = props.kind === "strip" ? Strip : Road
    return <Drawn {...props} isLoading={isLoading} />
}
