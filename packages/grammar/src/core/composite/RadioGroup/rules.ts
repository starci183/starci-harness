import type { RadioResultLabels, RadioOption, RadioGroupAppearance } from "./index.js"

// The look a radio group takes and the verdict of an answered one: plain values, which a server component can read too.

/** What a graded group says about one option. */
export const radioVerdictOf = (value: string, chosen: string | null, answer: string): keyof RadioResultLabels | undefined => {
    if (value === answer) return chosen === answer ? "right" : "answer"
    return value === chosen ? "wrong" : undefined
}

/** The appearance a group takes when the app names none: the grouped card as soon as one option carries a sentence or a reveal. */
export const radioGroupAppearanceOf = (options: ReadonlyArray<RadioOption>, appearance?: RadioGroupAppearance): RadioGroupAppearance =>
    appearance ?? (options.some((option) => option.description != null || option.reveal != null || option.disabledReason != null) ? "rows" : "plain")
