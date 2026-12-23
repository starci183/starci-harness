import { type TextWidth, stepTextWidth, STEP_PILL, linesOf } from "../stepCardSize.js"
import { triggersWords } from "./triggersWords.js"
import { hasModeBadge } from "./stateRules.js"
import { hasTopChip } from "./slots.js"
import type { StepShapeKind, StepShapeText, StepShapePort } from "./StepShape.js"

// The size and ports of a step shape: plain values, which a server component can read too.

/**
 * The control steps of a step graph that are drawn as a shape of their own, never as a card with rows (owner 2026-12-02, on the drawn mockups):
 * - `if` a diamond: the main way (yes) leaves its bottom vertex, the other (no) its right vertex;
 * - `switch` a flat hexagon with its count ("3 nhánh"): ONE exit at its bottom-mid into a hollow split bar (`StepBar look="split"`), each case dropping
 *   from the bar on its own;
 * - `parallel` a square-cornered rectangle: its bottom-mid into a solid fork bar, the branches meeting again at a solid join bar (`StepBar`);
 * - `wait` a pill with a clock: the main way leaves its bottom-mid, its timeout way its right-mid (the one solid line, its words on it);
 * - `end` a state machine's final state: a filled dark dot inside a ring, entered at its top, no way out, its reason as small words under it
 *   (`title`: "Xong", "Bị từ chối"); never a pill with words in it.
 * A loop is no shape: it is one compact node (`LoopNode`).
 */
export const STEP_SHAPES = ["if", "switch", "parallel", "wait", "end"] as const

/** The box of each shape, in graph units (px at zoom 1): the canvas lays the node out at this size and draws no border of its own (the shape is its outline). */
export const STEP_SHAPE: Readonly<Record<StepShapeKind, { readonly width: number; readonly height: number }>> = {
    if: { width: 196, height: 112 },
    switch: { width: 196, height: 80 },
    parallel: { width: 196, height: 72 },
    wait: { width: 196, height: 64 },
    end: { width: 160, height: 52 },
}

/**
 * An end's mark, in its box (`STEP_SHAPE.end`): the ring's outer size (`size`, its centre at the box's top-mid plus half of it), the ring's stroke and the
 * dot's radius; the reason's caption line stands under it, the room left in the box.
 */
export const STEP_END = { size: 32, ring: 2, dot: 10 } as const

/** The room across a shape's description: a diamond's middle 60%, a hexagon less its points, a wait less its clock, a rectangle less its insets. */
const SHAPE_ACROSS: Readonly<Record<StepShapeKind, number>> = { if: 117, switch: 148, parallel: 172, wait: 140, end: 160 }

/** Whether a shape draws a triggers pill: not an end (an end is entered by a run, never by a trigger), and only when `triggers` > 0 with the app's words. */
export const shapeHasPill = (shape: StepShapeKind, text: StepShapeText | undefined): boolean => shape !== "end" && triggersWords(text) !== undefined

/**
 * The frame a shape draws its outline at (owner 2026-12-02, final: a description wraps to two lines and never leaves its shape): `STEP_SHAPE[shape]`, taller
 * when its words need it. Its column is the name (one or two 20px lines), after 4px the description's one or two 17px lines, the switch's count (4 + 20), the waiting line
 * (16) and the mode badge's footer row (8 + 16; rule 3: in the body, never on the border); a shape keeps 12px over and under it (6 more under a top chip,
 * 12 more over a triggers pill: `STEP_PILL.triggersRoom`), and a diamond is tall enough that the column fits its middle 40% (its triggers pill straddles
 * its bottom vertex, under that column, so a diamond never grows for it). An end never grows.
 */
export const stepShapeFrame = (shape: StepShapeKind, text?: StepShapeText, width: TextWidth = stepTextWidth): { readonly width: number; readonly height: number } => {
    const base = STEP_SHAPE[shape]
    if (text === undefined || shape === "end") return base
    const description = text.subtitle === undefined || text.subtitle === "" ? 0 : linesOf(text.subtitle, SHAPE_ACROSS[shape], 12, 400, 2, width)
    // The name wraps to two lines before it is cut: it never leaves the shape.
    const name = Math.max(1, linesOf(text.title, SHAPE_ACROSS[shape], 14, 500, 2, width)) * 20
    const column = name + (description === 0 ? 0 : 4 + description * 17) + (text.count === undefined || text.count === "" ? 0 : 24) + (text.waiting === undefined || text.waiting === "" ? 0 : 16) + (hasModeBadge(text) ? 8 + 16 : 0)
    const drop = hasTopChip(text) ? 6 : 0
    const room = shape !== "if" && shapeHasPill(shape, text) ? STEP_PILL.triggersRoom : 0
    const height = shape === "if" ? Math.ceil((column + drop) / 0.4) : column + 24 + drop + room
    return { width: base.width, height: Math.max(base.height, height) }
}

/**
 * The layout box of a shape: its frame (`stepShapeFrame`) and, under a triggers pill, the pill's half that stands below the frame (`STEP_PILL.below`), so the
 * wire starts at the pill's bottom, never through it, and the next step keeps clear of it; a diamond's pill straddles its bottom vertex the same way. Lay
 * the node out at this box, and pass the same props to `stepShapePorts`.
 */
export const stepShapeSize = (shape: StepShapeKind, text?: StepShapeText, width: TextWidth = stepTextWidth): { readonly width: number; readonly height: number } => {
    const frame = stepShapeFrame(shape, text, width)
    return shapeHasPill(shape, text) ? { width: frame.width, height: frame.height + STEP_PILL.below } : frame
}

/**
 * The drawn part of a shape's box when it is narrower than the box (node frame): an end's ring (`STEP_END.size`) at the top-mid of a box as wide as its
 * caption. Pass it as `SizedNode.body`, so a wire into the end from the side lands on the ring. Every other shape fills its box: undefined.
 */
export const stepShapeBody = (shape: StepShapeKind, text?: StepShapeText): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | undefined => {
    if (shape !== "end") return undefined
    const { width } = stepShapeSize(shape, text)
    return { x: (width - STEP_END.size) / 2, y: 0, width: STEP_END.size, height: STEP_END.size }
}

/** The ports of a shape: `in` (an edge enters), `out` (the main way, or the one exit into a bar), `side` (the other way of an if, a wait's timeout). */
export const STEP_SHAPE_PORT = { in: "in", out: "out", side: "side" } as const

/**
 * The ports of a shape, always at the middles of its box's sides (a diamond's vertices are those middles), for a top-down step graph: `in` at the top-mid;
 * `out` at the bottom-mid of the box (every shape but `end`; under a triggers pill, centred on the bottom border or vertex, the pill's bottom: rule 2);
 * `side` at the right-mid of the frame (`if` and `wait` only: an if's no goes right, its yes down, one wire per port). Pass the out ports to
 * `layoutLayered` with their `at` (FIXED_POS), so each wire leaves exactly its vertex, side middle or pill bottom.
 */
export const stepShapePorts = (shape: StepShapeKind, text?: StepShapeText): readonly StepShapePort[] => {
    const { width, height } = stepShapeSize(shape, text)
    const frame = stepShapeFrame(shape, text).height
    const ports: StepShapePort[] = [{ id: "in", side: "NORTH", at: { x: width / 2, y: 0 } }]
    if (shape !== "end") ports.push({ id: "out", side: "SOUTH", at: { x: width / 2, y: height } })
    if (shape === "if" || shape === "wait") ports.push({ id: "side", side: "EAST", at: { x: width, y: frame / 2 } })
    return ports
}
