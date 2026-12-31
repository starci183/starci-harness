"use client"

import { createElement as h, type ReactElement } from "react"
import { Icon } from "../../../index.js"
import { TRIGGER_KIND_ICONS } from "./triggerIcons.js"
import { triggersWords } from "./triggersWords.js"

/**
 * The automatic triggers that point at a step (every step is a door a run may enter): how many, the app's words for the count and the press that opens the
 * app's drawer. A row says them at its end, a shape in a pill on its bottom edge; 0, no words or no count draws nothing.
 */
export interface StepTriggerSlots {
    readonly triggers?: number
    readonly triggerLabel?: (count: number) => string
    readonly onTriggersPress?: () => void
}

/** The triggers of a step, or null when it says none. */
export const triggersSlot = (slots: StepTriggerSlots): ReactElement | null => {
    const words = triggersWords(slots)
    return words === undefined || slots.triggers === undefined ? null : triggersPill(slots.triggers, words, slots.onTriggersPress)
}

const stay = (event: { stopPropagation: () => void }): void => event.stopPropagation()

/** The bolt and the words of a step's triggers: a button when they open something (its press never presses the step or drags the canvas), else plain. */
const triggersPill = (count: number, words: string, onPress: (() => void) | undefined): ReactElement => {
    const inside = [h("span", { key: "glyph", className: "starci-step-triggers-glyph", "aria-hidden": true }, h(Icon, { source: TRIGGER_KIND_ICONS.event, usage: "text" })), h("span", { key: "words" }, words)]
    const facts = { className: "starci-step-triggers starci-type-caption nodrag nopan", "data-count": count, title: words }
    return onPress === undefined
        ? h("span", facts, inside)
        : h("button", { ...facts, type: "button", onClick: (event: { stopPropagation: () => void }) => { stay(event); onPress() }, onPointerDown: stay, onKeyDown: stay }, inside)
}
