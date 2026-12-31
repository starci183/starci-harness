"use client"

import { useIsLoading } from "../../../core/regionScope.js"
import { Road } from "./Road.js"
import { Strip } from "./Strip.js"
import type { JourneyProps } from "./types.js"

export type { JourneyKind, JourneyLabels, JourneyProps, JourneyTone } from "./types.js"

/**
 * COMPOSITE - `Journey` (Offset Pop, in place of `Stepper`): where the reader is in what comes in an order, and what to do now. `kind="road"` (the flow
 * is what the screen is about) draws the path, the current stop holding the one action. `kind="strip"` is the same flow in a card, above a form or beside
 * other content: one tile per stop, or the count and the current name when the tiles would not fit. It takes `StepperStep`s; the state of each is
 * Stepper's (`stepStateFor`). The current stop carries `aria-current="step"`, and every state is words too.
 * Use when the reader walks an order, a sign-up, an assistant's steps, a learning path or a failed send; not when the entries already happened:
 * `Timeline`; not for an amount with no named stops: `Progress`; not when the steps wait for answers: `Wizard`.
 */
export const Journey = (props: JourneyProps) => {
    const isLoading = useIsLoading(props.isLoading)
    const Drawn = props.kind === "strip" ? Strip : Road
    return <Drawn {...props} isLoading={isLoading} />
}
