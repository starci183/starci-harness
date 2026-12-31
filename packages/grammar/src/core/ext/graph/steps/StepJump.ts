"use client"

import { createElement as h, type ReactElement, type ReactNode } from "react"
import { Text } from "../../../index.js"
import type { LayoutPort } from "../layout.js"
import { STEP_JUMP, stepJumpPorts } from "./jumps.js"

export interface StepJumpProps {
    /** The step the road goes back to, given back by `onJump`. */
    readonly targetId: string
    /** The whole words, the app's: where the road goes and, in a run, how often it went ("Back to: Draft the reply", "Back to: Draft the reply · 3 times"). */
    readonly label: string
    /** The width the layout gave it (`JumpPlace.width`). */
    readonly width?: number
    /** Fires with `targetId` when it is pressed: the app pans to the target, selects it and flashes it. */
    readonly onJump?: (targetId: string) => void
    /** The run: `taken` it went back this way; `untaken` it did not (faded). Left out, no run. */
    readonly run?: "taken" | "untaken"
    /** The target is selected: the jump wears the accent, so the reader sees every way back into it. */
    readonly isHighlighted?: boolean
    /** The app's handle at its port (`StepPort`, or an xyflow `Handle` with the port's id `in`). */
    readonly renderPort?: (port: LayoutPort) => ReactNode
}

/** Use when a road of a workflow graph goes back to an earlier step; not for a loop: `LoopNode`. One pill that says where it goes and takes the reader there. */
export const StepJump = ({ targetId, label, width = STEP_JUMP.width, onJump, run, isHighlighted, renderPort }: StepJumpProps): ReactElement =>
    h(
        "span",
        { className: "starci-step-jump nodrag nopan", "data-run": run, "data-highlighted": isHighlighted === true ? "true" : undefined, "data-target": targetId, style: { inlineSize: width, blockSize: STEP_JUMP.height } },
        h("button", { type: "button", className: "starci-step-jump-press", title: label, onClick: () => onJump?.(targetId) }, h(Text, { role: "caption", overflow: "truncate" }, label)),
        renderPort === undefined ? null : stepJumpPorts(width).map((port) => h("span", { key: port.id, className: "starci-step-shape-port", style: { insetInlineStart: port.at?.x, insetBlockStart: port.at?.y } }, renderPort(port))),
    )
