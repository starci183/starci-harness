import { STEP_CARD } from "../stepCardSize.js"
import { LAYERED_STEP_SPACING } from "../layered.js"
import type { StepBarLook, StepBarPort } from "./StepBar.js"

// The size and ports of a step bar: plain values, which a server component can read too.

/**
 * The geometry of a bar: `pitch` the distance between two drops (a card's width and the room between two columns of a step graph, so each drop stands
 * over its own column), `thickness` the drawn bar (a split bar is thinner and hollow), `inset` the room past the outer drops.
 */
export const STEP_BAR = { pitch: STEP_CARD.width + LAYERED_STEP_SPACING.nodeNode, thickness: 8, split: 6, inset: 24 } as const

/** The box of a bar of `count` drops: as wide as its outer drops plus the inset each side, as tall as its bar. */
export const stepBarSize = (look: StepBarLook, count: number): { readonly width: number; readonly height: number } => ({
    width: Math.max(1, count - 1) * STEP_BAR.pitch + 2 * STEP_BAR.inset,
    height: look === "split" ? STEP_BAR.split : STEP_BAR.thickness,
})

/**
 * The ports of a bar, each at a fixed point (`layoutLayered` FIXED_POS): a split or fork bar is entered at its top-mid (`in`) and left by `out:0`, `out:1`, ...
 * along its bottom, one per column, `STEP_BAR.pitch` apart; a join bar is entered by `in:0`, `in:1`, ... along its top and left at its bottom-mid (`out`).
 */
export const stepBarPorts = (look: StepBarLook, count: number): readonly StepBarPort[] => {
    const { width, height } = stepBarSize(look, count)
    const column = (index: number): number => STEP_BAR.inset + index * STEP_BAR.pitch
    const many = Array.from({ length: count }, (_, index) => index)
    if (look === "join") return [...many.map((index): StepBarPort => ({ id: `in:${String(index)}`, side: "NORTH", at: { x: column(index), y: 0 } })), { id: "out", side: "SOUTH", at: { x: width / 2, y: height } }]
    return [{ id: "in", side: "NORTH", at: { x: width / 2, y: 0 } }, ...many.map((index): StepBarPort => ({ id: `out:${String(index)}`, side: "SOUTH", at: { x: column(index), y: height } }))]
}
