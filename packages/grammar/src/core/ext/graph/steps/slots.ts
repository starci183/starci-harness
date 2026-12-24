import type { StepRunStatus } from "./state.js"

// Which chip a step's top slot shows, as plain rules: no "use client", because a layout computed on the server asks them.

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
