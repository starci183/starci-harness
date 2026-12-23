"use client"

import { createElement as h, type ReactElement, type ReactNode } from "react"
import { Text } from "../../../index.js"
import type { LayoutPort } from "../layout.js"
import { stepBarPorts, stepBarSize } from "./stepBarSize.js"

/**
 * The bars of a step graph (owner 2026-12-02): `split` the thin hollow bar a switch's one exit drops into, each case leaving it on its own; `fork` the solid
 * bar a parallel step's branches leave at once; `join` the solid bar they meet at again, with the app's join words ("gộp: chờ đủ", "gộp: nhánh đầu tiên").
 */
export type StepBarLook = "split" | "fork" | "join"

/** A bar's port: `in` (or `in:<i>` on a join), `out:<i>` (or `out` on a join), at the bar's edge over its column. */
export type StepBarPort = LayoutPort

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
