"use client"

import { createElement as h, type ReactElement } from "react"
import { Badge, InlineStatus, type BadgeTone } from "../../../index.js"
import { EdgeSlotContext } from "../../../edgeSlotContext.js"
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
    h(
        "span",
        { className: "starci-step-state starci-type-caption", "data-slot": "top", "data-tone": stepStateTone(status.state), "data-state": status.state },
        h(EdgeSlotContext.Provider, { value: true }, h(InlineStatus, { state: status.state, label: status.label })),
    )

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

/** Whether a step draws a mode badge: a mode other than `auto` and the app's words for it. */
export const hasModeBadge = ({ mode, modeLabels }: StepSetupSlots): boolean => mode !== undefined && mode !== "auto" && modeLabels !== undefined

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

export const waitingLine = ({ waiting }: StepSetupSlots): ReactElement | null =>
    waiting === undefined || waiting === "" ? null : h("span", { className: "starci-step-waiting starci-type-caption" }, waiting)

/**
 * An edit tag of the editor (owner 2026-12-18, rule 7): `problem` ("Có lỗi"), `changed` ("Đã đổi") or `new` ("Mới"), the app's words through
 * `tagLabels`. A step shows ONE: the first of `STEP_EDIT_TAGS` it carries.
 */
export const STEP_EDIT_TAGS = ["problem", "changed", "new"] as const
export type StepEditTag = (typeof STEP_EDIT_TAGS)[number]

/** The words of each edit tag, in the app's language ("Có lỗi", "Đã đổi", "Mới"). */
export type StepEditTagLabels = Readonly<Record<StepEditTag, string>>

/**
 * The node's ONE badge slot, centred on its top border (owner 2026-12-18, rule 7), shared by `StepCard`, `StepShape` and `LoopNode`: in the run view
 * (`status`) it shows the run status chip; in the editor it shows the edit tag (`tags` with the app's `tagLabels`). When both are given, the run status
 * wins. No badge of a step ever sits in a corner.
 */
export interface StepSlotSlots {
    readonly status?: StepRunStatus
    /** The edit tags that apply to the step in the editor; the slot shows one, by priority: `problem`, then `changed`, then `new`. */
    readonly tags?: readonly StepEditTag[]
    /** The words of the edit tags. Required to draw a tag. */
    readonly tagLabels?: StepEditTagLabels
}

/** The edit tag a step shows: the first of `STEP_EDIT_TAGS` it carries, or undefined. */
export const stepEditTag = (tags: readonly StepEditTag[] | undefined): StepEditTag | undefined => (tags === undefined ? undefined : STEP_EDIT_TAGS.find((tag) => tags.includes(tag)))

/** What the top slot shows: `status` in a run, else the edit tag (when the app gives its words), else nothing. */
export const stepSlotOf = (slots: StepSlotSlots | undefined): "status" | StepEditTag | undefined => {
    if (slots?.status !== undefined) return "status"
    const tag = stepEditTag(slots?.tags)
    return tag === undefined || slots?.tagLabels === undefined ? undefined : tag
}

/** Whether the top slot draws a chip (a status or an edit tag), so the step keeps its content clear of it and a wire into its top ends on the chip's top. */
export const hasTopChip = (slots: StepSlotSlots | undefined): boolean => stepSlotOf(slots) !== undefined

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
