"use client"

import { createElement as h, type ReactElement, type ReactNode } from "react"
import { Text } from "../../../index.js"
import type { LayoutPort } from "../layout.js"
import { stepBarPorts, stepBarSize } from "./stepBarSize.js"

/** The bars of a parallel step: `fork` the one its branches leave at once, `join` the one they meet at again. */
export type StepBarLook = "fork" | "join"

/** A bar's port: `in` (or `in:<i>` on a join), `out:<i>` (or `out` on a join), at the bar's edge over its branch. */
export type StepBarPort = LayoutPort

export interface StepBarProps {
    readonly look: StepBarLook
    /** How many branches leave a fork or meet at a join. */
    readonly count: number
    /** The width the layout gave the bar (`layoutSteps`: over its branches and a little past them). */
    readonly width?: number
    /** A join's words, the app's ("Waits for all"); a muted caption under the bar's end. */
    readonly label?: string
    /** A bar the run did not reach: it fades like the wires around it. */
    readonly dimmed?: boolean
    /** The app's handle at a port (an xyflow `Handle` with the port's id). */
    readonly renderPort?: (port: StepBarPort) => ReactNode
}

/** Use when the branches of a parallel step leave or meet again; not for the cases of a switch, which leave its shape. Never pressed, never selected. */
export const StepBar = ({ look, count, width: given, label, dimmed, renderPort }: StepBarProps): ReactElement => {
    const { width, height } = stepBarSize(count, given)
    return h(
        "span",
        { className: "starci-step-bar", "data-look": look, "data-dimmed": dimmed === true ? "true" : undefined, style: { inlineSize: width, blockSize: height }, "aria-hidden": label === undefined ? true : undefined },
        label === undefined || label === "" ? null : h("span", { className: "starci-step-bar-label" }, h(Text, { role: "caption" }, label)),
        renderPort === undefined ? null : stepBarPorts(look, count, given).map((port) => h("span", { key: port.id, className: "starci-step-shape-port", style: { insetInlineStart: port.at?.x, insetBlockStart: port.at?.y } }, renderPort(port))),
    )
}
