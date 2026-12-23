"use client"

import { createElement as h, type ReactElement, type ReactNode } from "react"
import { Text } from "../../../index.js"
import { LAYERED_STEP_SPACING } from "../layered.js"
import type { LayoutPort } from "../layout.js"
import { STEP_CARD } from "../stepCardSize.js"

/**
 * The bars of a step graph (owner 2026-12-02): `split` the thin hollow bar a switch's one exit drops into, each case leaving it on its own; `fork` the solid
 * bar a parallel step's branches leave at once; `join` the solid bar they meet at again, with the app's join words ("gộp: chờ đủ", "gộp: nhánh đầu tiên").
 */
export type StepBarLook = "split" | "fork" | "join"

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

/** A bar's port: `in` (or `in:<i>` on a join), `out:<i>` (or `out` on a join), at the bar's edge over its column. */
export type StepBarPort = LayoutPort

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

export interface StepBarProps {
    readonly look: StepBarLook
    /** How many cases or branches leave (split, fork) or meet (join) the bar. */
    readonly count: number
    /** A join bar's words, the app's ("gộp: chờ đủ"); a muted caption under the bar's end. */
    readonly label?: string
    /** A bar the run did not reach: it fades like the wires around it. */
    readonly dimmed?: boolean
    /** The app's handle at a port (an xyflow `Handle` with the port's id). */
    readonly renderPort?: (port: StepBarPort) => ReactNode
}

/**
 * A bar of a step graph, drawn at `stepBarSize(look, count)`: a split bar thin and hollow in the line colour, a fork or join bar solid. It is never
 * pressed and never selected; its words (a join's) stand under its right end.
 */
export const StepBar = ({ look, count, label, dimmed, renderPort }: StepBarProps): ReactElement => {
    const { width, height } = stepBarSize(look, count)
    return h(
        "span",
        { className: "starci-step-bar", "data-look": look, "data-dimmed": dimmed === true ? "true" : undefined, style: { inlineSize: width, blockSize: height }, "aria-hidden": label === undefined ? true : undefined },
        label === undefined || label === "" ? null : h("span", { className: "starci-step-bar-label" }, h(Text, { role: "caption" }, label)),
        renderPort === undefined ? null : stepBarPorts(look, count).map((port) => h("span", { key: port.id, className: "starci-step-shape-port", style: { insetInlineStart: port.at?.x, insetBlockStart: port.at?.y } }, renderPort(port))),
    )
}
