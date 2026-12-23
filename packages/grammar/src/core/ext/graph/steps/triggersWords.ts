import { hasTriggersPill } from "../stepCardSize.js"
import type { StepTriggerSlots } from "./triggers.js"

// The words of a triggers pill: plain values, which a server component can read too.

/** The pill's words when the step draws one (`triggers` above 0 and the app's `triggerLabel`), else undefined. */
export const triggersWords = (slots: StepTriggerSlots | undefined): string | undefined =>
    hasTriggersPill(slots) && slots?.triggers !== undefined && slots.triggerLabel !== undefined ? slots.triggerLabel(slots.triggers) : undefined
