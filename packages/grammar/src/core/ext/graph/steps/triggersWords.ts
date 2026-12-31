import { hasTriggers } from "../stepCardSize.js"
import type { StepTriggerSlots } from "./triggers.js"

// The words of a step's triggers: plain values, which a server component can read too.

/** The words of a step's triggers when it says them (`triggers` above 0 and the app's `triggerLabel`), else undefined. */
export const triggersWords = (slots: StepTriggerSlots | undefined): string | undefined =>
    hasTriggers(slots) && slots?.triggers !== undefined && slots.triggerLabel !== undefined ? slots.triggerLabel(slots.triggers) : undefined
