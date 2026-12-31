import type { LayoutPort } from "../layout.js"
import type { StepBarLook } from "./StepBar.js"

// The size and ports of a step bar: plain values, which a server component can read too.

/** The geometry of a bar: how thick it is drawn, how far it reaches past its outer branches, and the space between two branches when no layout says. */
export const STEP_BAR = { thickness: 6, inset: 23, pitch: 254 } as const

/** The box of a bar of `count` branches: the width the layout gave it (`layoutSteps`), else one `STEP_BAR.pitch` between two branches. */
export const stepBarSize = (count: number, width?: number): { readonly width: number; readonly height: number } => ({
    width: width ?? Math.max(1, count - 1) * STEP_BAR.pitch + 2 * STEP_BAR.inset,
    height: STEP_BAR.thickness,
})

/** The ports of a bar: a fork is entered at its top-mid (`in`) and left by `out:0`, `out:1`, ... along its bottom; a join is entered by `in:0`, `in:1`, ... and left at its bottom-mid (`out`). */
export const stepBarPorts = (look: StepBarLook, count: number, width?: number): readonly LayoutPort[] => {
    const box = stepBarSize(count, width)
    const column = (index: number): number => (count < 2 ? box.width / 2 : STEP_BAR.inset + (index * (box.width - 2 * STEP_BAR.inset)) / (count - 1))
    const many = Array.from({ length: count }, (_, index) => index)
    if (look === "join") return [...many.map((index): LayoutPort => ({ id: `in:${String(index)}`, side: "NORTH", at: { x: column(index), y: 0 } })), { id: "out", side: "SOUTH", at: { x: box.width / 2, y: box.height } }]
    return [{ id: "in", side: "NORTH", at: { x: box.width / 2, y: 0 } }, ...many.map((index): LayoutPort => ({ id: `out:${String(index)}`, side: "SOUTH", at: { x: column(index), y: box.height } }))]
}
