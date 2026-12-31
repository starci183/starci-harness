"use client"

import { createElement as h, type ReactElement } from "react"
import { Badge, InlineStatus, type BadgeTone } from "../../../index.js"
import { EdgeSlotContext } from "../../../edgeSlotContext.js"
import type { InlineStatusState } from "../../../leaf/InlineStatus/index.js"
import type { StepCardMode, StepCardModeLabels } from "../StepCard.js"
import { stepSlotOf, type StepEditTag, type StepSlotSlots } from "./slots.js"
import { stepStateTone } from "./stateRules.js"

/**
 * The run view's state of a step shape, a loop node or a round: a step-mark state (`done`, `running`, `waiting`, `error`, `skipped`, `notRun`) or a run
 * state of the subject tile (`needsYou`, `ask`, `pending`, `expired`, `stopped`, `idle`), and the app's words for it ("Round 3/5 · Waiting"). The chip on
 * the top edge says the words after the state's glyph (`InlineStatus`); the outline takes the state's tone.
 */
export interface StepRunStatus {
    readonly state: InlineStatusState
    readonly label: string
}

/**
 * The run's state on a step's top edge: the state's glyph and the app's words ("Done · 12s") as a chip in the state's soft pair, ringed in the surface so the
 * wire into the step ends at it.
 */
export const stateChip = (status: StepRunStatus): ReactElement =>
    h(
        "span",
        { className: "starci-step-state starci-type-caption", "data-slot": "top", "data-tone": stepStateTone(status.state), "data-state": status.state },
        h(InlineStatus, { state: status.state, label: status.label }),
    )

/**
 * One short state at the end of a step's row, the app's words: with a `tone` a soft chip, for what asks something of the reader ("1 waiting for you"); with none
 * a plain muted count ("12 today").
 */
export interface StepRowState {
    readonly label: string
    readonly tone?: "info" | "success" | "warning" | "danger"
}

/** What every step says of itself beside its name: how it runs (`auto` or left out draws nothing) and one short state. */
export interface StepSetupSlots {
    readonly mode?: StepCardMode
    readonly modeLabels?: StepCardModeLabels
    readonly state?: StepRowState
}

const MODE_TONE: Readonly<Record<Exclude<StepCardMode, "auto">, BadgeTone>> = {
    ask: "warning",
    studio: "accent",
    manual: "neutral",
}

/** The mode badge's element: the core `Badge` in the mode's tone (`ask` warning, `studio` accent, `manual` neutral; `auto` draws none). */
export const modeChip = (mode: Exclude<StepCardMode, "auto">, words: string): ReactElement =>
    h("span", { className: "starci-step-card-mode", "data-mode": mode }, h(Badge, { tone: MODE_TONE[mode] }, words))

export const modeBadge = ({ mode, modeLabels }: StepSetupSlots): ReactElement | null =>
    mode === undefined || mode === "auto" || modeLabels === undefined ? null : modeChip(mode, modeLabels[mode])

/** The element of a step's short state: a soft chip in its tone, or plain muted words. */
export const rowState = ({ state }: StepSetupSlots): ReactElement | null =>
    state === undefined || state.label === "" ? null : state.tone === undefined ? h("span", { className: "starci-step-count starci-type-caption" }, state.label) : h("span", { className: "starci-step-chip" }, h(Badge, { tone: state.tone }, state.label))

/**
 * The top slot's element: the status chip (`stateChip`, `InlineStatus` unchanged: the state's glyph and tone, then the words) or the edit tag chip (the
 * same bordered pill, neutral, the app's word, as the app's neutral tag badge rendered it: no glyph and no tone of its own),
 * centred on the top border (`.starci-step-state`, `data-slot="top"`), or null.
 */
export const topSlot = (slots: StepSlotSlots): ReactElement | null => {
    const shown = stepSlotOf(slots)
    if (shown === undefined) return null
    if (shown === "status" && slots.status !== undefined) return stateChip(slots.status)
    const tag = shown as StepEditTag
    const words = slots.tagLabels?.[tag] ?? ""
    return h(
        "span",
        { className: "starci-step-state starci-step-tag starci-type-caption", "data-slot": "top", "data-tag": tag, title: words },
        h(EdgeSlotContext.Provider, { value: true }, h(Badge, { tone: "neutral" }, words)),
    )
}
