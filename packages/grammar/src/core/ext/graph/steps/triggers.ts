"use client"

import type { ReactElement } from "react"
import { triggersPill } from "../StepCard.js"
import { triggersWords } from "./triggersWords.js"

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

/** The triggers pill element of a shape or loop, or null when it draws none. */
export const triggersSlot = (slots: StepTriggerSlots): ReactElement | null => {
    const words = triggersWords(slots)
    return words === undefined || slots.triggers === undefined ? null : triggersPill(slots.triggers, words, slots.onTriggersPress)
}
