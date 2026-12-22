import type { StepperStepState } from "../../../core/composite/Stepper/index.js"
import { Icon } from "../../../core/leaf/Icon/index.js"
import { HeroArrowPath, HeroExclamationTriangle, HeroPause } from "../../../core/leaf/Icon/heroicons.js"

const GLYPHS = { running: HeroArrowPath, error: HeroExclamationTriangle, paused: HeroPause } as const

/** The visible icon and word of a stop that is running, failed or paused: the pawn's pose is never the only carrier. */
export const StateWords = ({ state, words }: { readonly state: StepperStepState; readonly words: string }) =>
    state === "running" || state === "error" || state === "paused" ? (
        <span className="starci-op-journey-state" data-grammar-step-state={state}>
            <Icon source={GLYPHS[state]} usage="text" />
            {words}
        </span>
    ) : null
