"use client"

import type { ReactElement } from "react"
import { triggersPill } from "../StepCard.js"
import { hasTriggersPill } from "../stepCardSize.js"

/**
 * The triggers pill every step shape and loop node shares with `StepCard` (owner 2026-12-02, final: every step is a door a run may enter): how many
 * automatic triggers point at the step, the app's words for the count, and the press that opens the app's drawer. The pill is the card's own
 * (`triggersPill`): the bolt and "3 trigger" in a bordered pill seated on the bottom edge; 0, no words or no count draws nothing.
 */
export interface StepTriggerSlots {
    readonly triggers?: number
    readonly triggerLabel?: (count: number) => string
    readonly onTriggersPress?: () => void
}

/** The pill's words when the step draws one (`triggers` above 0 and the app's `triggerLabel`), else undefined. */
export const triggersWords = (slots: StepTriggerSlots | undefined): string | undefined =>
    hasTriggersPill(slots) && slots?.triggers !== undefined && slots.triggerLabel !== undefined ? slots.triggerLabel(slots.triggers) : undefined

/** The triggers pill element of a shape or loop, or null when it draws none. */
export const triggersSlot = (slots: StepTriggerSlots): ReactElement | null => {
    const words = triggersWords(slots)
    return words === undefined || slots.triggers === undefined ? null : triggersPill(slots.triggers, words, slots.onTriggersPress)
}
