import type { PresentationState } from "../../../common/state.js"
import { HeroCheckCircle, HeroExclamationCircle, HeroExclamationTriangle, HeroInformationCircle, type HeroGlyph } from "./heroicons.js"

/**
 * THE STATUS MARK of a notice, the one an `Alert` and a `Toast` draw: a Heroicons 24 outline glyph at its native 24px and stroke (contexts/grammar/rule/icon/icon.size.yaml).
 * An error is the "!" in a circle, never the cross, which reads as a second close button. `pending` has no glyph: it draws a 24px spinner.
 */
export const STATUS_GLYPH: Readonly<Record<Exclude<PresentationState, "pending">, HeroGlyph>> = {
    informative: HeroInformationCircle,
    affirmative: HeroCheckCircle,
    cautionary: HeroExclamationTriangle,
    negative: HeroExclamationCircle,
    neutral: HeroInformationCircle,
    unavailable: HeroInformationCircle,
}
