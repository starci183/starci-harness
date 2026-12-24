import type { StepperStep, StepperStepState } from "../../../core/composite/Stepper/index.js"
import type { NoChildren } from "../../../core/tier.js"

/** `road` is the whole flow with its words and the one action; `strip` is the flow in a card or above a form. */
export type JourneyKind = "road" | "strip"
/** `plain` is a view about money: the pawn only stands (contexts/grammar/offset-pop/why/character). */
export type JourneyTone = "plain"

/** The words Journey says, all the app's: one per state, the closed stop, and the position line (`{current}`, `{total}`). */
export type JourneyLabels = Partial<Record<StepperStepState, string>> & {
    readonly locked?: string
    readonly position?: string
}

export type JourneyProps = NoChildren & {
    /** Names the progress landmark, e.g. "Order progress". */
    readonly label: string
    readonly steps: ReadonlyArray<StepperStep>
    readonly currentStepId: string
    /** Defaults to `road`. */
    readonly kind?: JourneyKind
    /** `plain` for money: the pawn stands and nothing on it moves or changes pose. */
    readonly tone?: JourneyTone
    /** Present when a passed stop can be opened again: each finished stop becomes a button. */
    readonly onStepSelect?: (id: string) => void
    /** English when left out. */
    readonly labels?: JourneyLabels
    /** The flow's own data is not here yet: the same road drawn dashed, `aria-busy`, nothing pressable. */
    readonly isLoading?: boolean
}

export const JOURNEY_LABELS: Required<JourneyLabels> = {
    complete: "Done",
    current: "You are here",
    running: "In progress",
    upcoming: "Not yet",
    error: "Failed",
    paused: "Paused",
    locked: "Locked",
    position: "Step {current} of {total}",
}

export const positionOf = (template: string, current: number, total: number): string =>
    template.replace("{current}", String(current)).replace("{total}", String(total))
