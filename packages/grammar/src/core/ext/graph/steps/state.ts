"use client"

import { createElement as h, type ReactElement } from "react"
import { InlineStatus } from "../../../index.js"
import { MARK_STATE_ACTIVITY, TILE_ACTIVITY_LOOK, type TileActivity, type TileActivityTone } from "../../../leaf/IconTile/index.js"
import type { InlineStatusState } from "../../../leaf/InlineStatus/index.js"
import type { StepCardMode, StepCardModeLabels } from "../StepCard.js"

/**
 * The run view's state of a step shape, a loop node or a round: a step-mark state (`done`, `running`, `waiting`, `error`, `skipped`, `notRun`) or a run
 * state of the subject tile (`needsYou`, `ask`, `pending`, `expired`, `stopped`, `idle`), and the app's words for it ("Vòng 3/5 · Đang đợi"). The chip on
 * the top edge says the words after the state's glyph (identity-mark (A)); the outline takes the state's tone.
 */
export interface StepRunStatus {
    readonly state: InlineStatusState
    readonly label: string
}

/** The tone a state paints an outline in: a step-mark state maps through `MARK_STATE_ACTIVITY`, so a shape, its chip and its tile always agree. */
export const stepStateTone = (state: InlineStatusState): TileActivityTone => {
    const activity: TileActivity = state in MARK_STATE_ACTIVITY ? MARK_STATE_ACTIVITY[state as keyof typeof MARK_STATE_ACTIVITY] : (state as TileActivity)
    return TILE_ACTIVITY_LOOK[activity].tone
}

/**
 * The status pill on a step's top edge (owner 2026-12-02, final): the core's InlineStatus (the state's glyph and the app's words, "Xong · <1s") in a
 * bordered pill seated on the edge, the surface fill and a 1px border in the state's tone (`stepStateTone`), the look of the edge-label pills. The step
 * moves its content down so its tile keeps 4px clear of it.
 */
export const stateChip = (status: StepRunStatus): ReactElement =>
    h("span", { className: "starci-step-state starci-type-caption", "data-tone": stepStateTone(status.state), "data-state": status.state }, h(InlineStatus, { state: status.state, label: status.label }))

/**
 * The setup slots every step shape and loop node shares with `StepCard`: the mode badge (`auto` none, `ask` amber, `studio` purple, `manual` grey, the
 * same `.starci-step-card-mode` look) and one muted line of how many items wait at the step ("3 đang chờ"), both the app's words.
 */
export interface StepSetupSlots {
    readonly mode?: StepCardMode
    readonly modeLabels?: StepCardModeLabels
    /** One muted line under the step's words: how many items wait at it, in the app's words. */
    readonly waiting?: string
}

export const modeBadge = ({ mode, modeLabels }: StepSetupSlots): ReactElement | null => {
    const badge = mode === undefined || mode === "auto" || modeLabels === undefined ? undefined : modeLabels[mode]
    return badge === undefined ? null : h("span", { className: "starci-step-card-mode starci-type-caption", "data-mode": mode }, badge)
}

export const waitingLine = ({ waiting }: StepSetupSlots): ReactElement | null =>
    waiting === undefined || waiting === "" ? null : h("span", { className: "starci-step-waiting starci-type-caption" }, waiting)
