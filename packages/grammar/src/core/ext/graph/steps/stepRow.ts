"use client"

import { createElement as h, type ReactElement } from "react"
import { Text, type IconSource } from "../../../index.js"
import type { StepCardActivity } from "../StepCard.js"
import { stepRowLines } from "../stepCardSize.js"
import { stepPeople, stepTile, type StepGiven } from "./given.js"
import { modeBadge, rowState, type StepSetupSlots } from "./state.js"
import { triggersSlot, type StepTriggerSlots } from "./triggers.js"

/** What the row of a step says: a card, a wait and a loop draw the same one. */
export interface StepRowFacts extends StepGiven, StepSetupSlots, StepTriggerSlots {
    readonly title: string
    readonly subtitle?: string
    readonly activity?: StepCardActivity
    readonly width?: number
    readonly isStacked?: boolean
}

/**
 * The one row of a step: its tile, its name over a muted line, and at its end the short state, how it runs, its triggers and its people. Where the width leaves
 * the words no room beside that end, they stand under the tile (`stepRowLines`).
 */
export const stepRow = (facts: StepRowFacts, glyph: IconSource): ReactElement => {
    const lines = stepRowLines(facts)
    // What asks something of the reader stands first, a plain count last, after the faces it counts for.
    const isCount = facts.state?.tone === undefined
    const state = rowState(facts)
    const ends = [isCount ? null : state, modeBadge(facts), triggersSlot(facts), stepPeople(facts), isCount ? state : null].filter((part) => part !== null)
    const words = h(
        "span",
        { className: "starci-step-row-words", title: facts.title },
        h("span", { className: "starci-step-row-name" }, h(Text, { role: "label.item", overflow: "clamp-2" }, facts.title)),
        facts.subtitle === undefined || facts.subtitle === "" ? null : h("span", { className: "starci-step-row-line", title: facts.subtitle }, h(Text, { role: "caption", tone: "muted", overflow: "clamp-2" }, facts.subtitle)),
    )
    return h(
        "span",
        { className: "starci-step-row", "data-stacked": lines.isStacked ? "true" : undefined },
        stepTile(glyph, facts.mark, facts.activity),
        words,
        ends.length === 0 ? null : h("span", { className: "starci-step-row-end" }, ...ends),
    )
}
