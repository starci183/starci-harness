import { type StepCardText, type StepRowBox, type TextWidth, STEP_CARD, STEP_PILL, hasEditTag, linesOf, stepRowHeight, stepRowLines, stepRowWidth, stepTextWidth } from "../stepCardSize.js"
import { triggersWords } from "./triggersWords.js"
import { hasModeBadge } from "./stateRules.js"
import type { StepShapeKind, StepShapeText, StepShapePort } from "./StepShape.js"

// The size and ports of a step shape: plain values, which a server component can read too.

/**
 * The steps of a graph that are drawn as a shape of their own, never as a card with rows:
 * - `if` a diamond, its two ways leaving its vertices;
 * - `switch` a flat hexagon, its cases leaving its bottom;
 * - `parallel` a rectangle whose branches leave a fork bar at once and meet again at a join bar (`StepBar`);
 * - `wait` the row of a card with round ends;
 * - `end` a state machine's final state: a dot inside a ring, its reason as small words under it (`title`: "Done", "Declined").
 * A loop is no shape: it is a card with a second one behind it (`LoopNode`).
 */
export const STEP_SHAPES = ["if", "switch", "parallel", "wait", "end"] as const

/** The box of each shape, in graph units (px at zoom 1). A shape is never wider than the column it stands in; a wait takes a card's width. */
export const STEP_SHAPE: Readonly<Record<StepShapeKind, { readonly width: number; readonly height: number }>> = {
    if: { width: 232, height: 108 },
    switch: { width: 240, height: 60 },
    parallel: { width: 220, height: 56 },
    wait: { width: STEP_CARD.width, height: STEP_CARD.height },
    end: { width: 200, height: 40 },
}

/** An end's mark at the top-mid of its box: the ring's outer size, its stroke and the dot's radius; the reason's line stands under it. */
export const STEP_END = { size: 20, ring: 2, dot: 5 } as const

/** How far a hexagon's points reach in, and the share of a diamond's width its words may take (the outline cuts the rest). */
export const STEP_SHAPE_CUT = { switch: 24, if: 0.62 } as const

/** The room across a shape's words at its width: a diamond's middle, a hexagon less its points, a rectangle less its insets. */
const acrossOf = (shape: StepShapeKind, width: number): number => (shape === "if" ? width * STEP_SHAPE_CUT.if : shape === "switch" ? width - 2 * STEP_SHAPE_CUT.switch - 8 : shape === "parallel" ? width - 24 : width)

/** Whether a shape says its triggers in a pill on its bottom edge: a wait says them at its row's end and an end is entered by no trigger. */
export const shapeHasPill = (shape: StepShapeKind, text: StepShapeText | undefined): boolean => shape !== "end" && shape !== "wait" && triggersWords(text) !== undefined

/** A shape's muted line: a switch's count of ways before what it reads ("3 ways · by channel"). */
export const shapeLine = (text: Pick<StepShapeText, "count" | "subtitle">): string => [text.count, text.subtitle].filter((part) => part !== undefined && part !== "").join(" · ")

/** A wait's words as the row of a card reads them. */
const rowText = (text: StepShapeText): StepCardText => text

/**
 * The frame a shape draws its outline at: its own box (`STEP_SHAPE`), narrower in a narrow column (`text.width`), and taller when its words need it: the name
 * over one or two lines, its muted line, its short state and how it runs. A diamond grows until the column of its words fits its middle.
 */
export const stepShapeFrame = (shape: StepShapeKind, text?: StepShapeText, measure: TextWidth = stepTextWidth): StepRowBox => {
    const base = STEP_SHAPE[shape]
    const width = Math.min(base.width, text?.width ?? base.width)
    if (text === undefined || shape === "end") return { width, height: base.height }
    if (shape === "wait") return { width, height: stepRowHeight(rowText(text), measure), isStacked: stepRowLines(rowText(text), measure).isStacked, oneLine: stepRowWidth(rowText(text), measure) }
    const across = acrossOf(shape, width)
    const line = shapeLine(text)
    const words = Math.max(1, linesOf(text.title, across, 14, 500, 2, measure)) * 18 + (line === "" ? 0 : 1 + linesOf(line, across, 12, 400, 2, measure) * 16)
    const column = words + (text.state === undefined ? 0 : text.state.tone === undefined ? 16 : 28) + (hasModeBadge(text) ? 28 : 0)
    return { width, height: Math.max(base.height, shape === "if" ? Math.ceil(column / 0.5) : column + 20) }
}

/** The layout box of a shape: its frame and, under a triggers pill, the pill's half that stands below it, so the way out starts at the pill's foot. */
export const stepShapeSize = (shape: StepShapeKind, text?: StepShapeText, measure: TextWidth = stepTextWidth): StepRowBox => {
    const frame = stepShapeFrame(shape, text, measure)
    const box = shapeHasPill(shape, text) ? { ...frame, height: frame.height + STEP_PILL.below } : frame
    return hasEditTag(text) ? { ...box, hasTag: true } : box
}

/** The ports of a shape: `in` (a road enters), `out` (its main way, or its one way into a bar), `side` (the other way of an if, a wait's time running out). */
export const STEP_SHAPE_PORT = { in: "in", out: "out", side: "side" } as const

/** The ports of a shape at the middles of its box's sides: `in` at the top, `out` at the bottom, `side` at the right of an if and of a wait. */
export const stepShapePorts = (shape: StepShapeKind, text?: StepShapeText): readonly StepShapePort[] => {
    const { width, height } = stepShapeSize(shape, text)
    const frame = stepShapeFrame(shape, text).height
    const ports: StepShapePort[] = [{ id: "in", side: "NORTH", at: { x: width / 2, y: 0 } }]
    if (shape !== "end") ports.push({ id: "out", side: "SOUTH", at: { x: width / 2, y: height } })
    if (shape === "if" || shape === "wait") ports.push({ id: "side", side: "EAST", at: { x: width, y: frame / 2 } })
    return ports
}
