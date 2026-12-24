"use client"

import { createElement as h, type ReactElement, type ReactNode } from "react"
import { Icon, IconTile, Text, type IconSource } from "../../../index.js"
import { type FlowLayout, type LayoutPort, type LinkEnds, type Measure, type SizedNode } from "../layout.js"
import type { GraphPosition } from "../types.js"
import { HeroArrowTurnUpLeft } from "../../../leaf/Icon/heroicons.js"
import { STEP_JUMP, stepJumpPorts } from "./jumps.js"

/** The side of its source a jump stands on: `EAST` (the right, unless a forward side road leaves there) or `WEST` (the left). */
export type JumpSide = "EAST" | "WEST"

export interface StepJumpProps {
    /** The step the road goes back to, given back by `onJump`. */
    readonly targetId: string
    /** The target step's title (one muted line, cut with an ellipsis; the whole words are its tooltip). */
    readonly title: string
    /** The target step's glyph, drawn in a small round tile (`IconTile size="item"`). */
    readonly icon?: IconSource
    /** The app's words after the title, in a run: how often the run went back this way ("3 lần"), drawn "<title> · <times>". */
    readonly times?: string
    /** The button's words, the app's ("Quay lại"); with the title they are the node's accessible name. */
    readonly backLabel: string
    /** Fires with `targetId` when the node or its button is pressed (click, Enter or Space): the app pans to the target, selects it and flashes it. */
    readonly onJump?: (targetId: string) => void
    /** The run: `taken` the run went back this way (its frame success green); `untaken` a way back it did not take (dashed frame, faded). Left out, the plain frame. */
    readonly run?: "taken" | "untaken"
    /** The target is selected: the jump is tinted in the accent, so the reader sees every way back into it. */
    readonly isHighlighted?: boolean
    /** The side of its source it stands on (`JumpPlace.side`): its port faces the source. Default `EAST`. */
    readonly side?: JumpSide
    /** The app's handle at its port (`StepPort`, or an xyflow `Handle` with the port's id `in`). */
    readonly renderPort?: (port: LayoutPort) => ReactNode
}

/**
 * A jump node, drawn at `STEP_JUMP`: the card border and radius on the surface, the target's small tile and title, the bordered back button with the return
 * glyph. The whole node presses (`nodrag nopan`, so a press never drags the canvas); the button is the keyboard's stop.
 */
export const StepJump = ({ targetId, title, icon, times, backLabel, onJump, run, isHighlighted, side, renderPort }: StepJumpProps): ReactElement => {
    const jump = onJump === undefined ? undefined : (): void => onJump(targetId)
    const words = times === undefined || times === "" ? title : `${title} · ${times}`
    return h(
        "span",
        {
            className: "starci-step-jump nodrag nopan",
            "data-run": run,
            "data-highlighted": isHighlighted === true ? "true" : undefined,
            "data-target": targetId,
            style: { inlineSize: STEP_JUMP.width, blockSize: STEP_JUMP.height },
            onClick: jump,
        },
        h(
            "span",
            { className: "starci-step-jump-head", title: words },
            h(IconTile, { source: icon ?? HeroArrowTurnUpLeft, tone: "neutral", size: "item" }),
            h("span", { className: "starci-step-jump-title" }, h(Text, { role: "caption", overflow: "truncate" }, words)),
        ),
        // The button's press bubbles to the node's one handler.
        h(
            "button",
            { type: "button", className: "starci-step-jump-back", "aria-label": `${backLabel}: ${title}` },
            h("span", { className: "starci-step-jump-glyph", "aria-hidden": true }, h(Icon, { source: HeroArrowTurnUpLeft, usage: "text" })),
            h(Text, { role: "label.field", overflow: "truncate" }, backLabel),
        ),
        renderPort === undefined ? null : stepJumpPorts(side).map((port) => h("span", { key: port.id, className: "starci-step-shape-port", style: { insetInlineStart: port.at?.x, insetBlockStart: port.at?.y } }, renderPort(port))),
    )
}

/** A jump `splitJumps` made: its id, the step it goes back to, the back link it stands for (the app's, as given) and its place in its source's stack. */
export interface StepJumpNode<L extends LinkEnds = LinkEnds> {
    readonly id: string
    readonly targetId: string
    readonly link: L
    /** Its place among the jumps of its source, top to bottom (0 for the first). */
    readonly index: number
    /** The side of its source it stands on: `WEST` when a forward side road leaves the source's right side, else `EAST`. */
    readonly side: JumpSide
}

export interface SplitJumpsOptions<L extends LinkEnds> {
    /** Which links go back to an earlier step: `layoutSteps` passes the edges its first layout turned (MODEL_ORDER cycle breaking). Left out, the links flagged `back`. */
    readonly isBack?: (link: L) => boolean
    /** Measures a connector's words, so the connector is long enough to hold their pill (default `estimateLabel`; a canvas passes `measureLabel`). */
    readonly measure?: Measure
}

export interface SplitJumps<L extends LinkEnds> {
    /** The nodes, each source of a jump with the `aside` its jumps and their connectors need on its jump side. No node is added. */
    readonly nodes: readonly SizedNode[]
    /** The links without the back links: the layout never sees a road back. */
    readonly links: readonly L[]
    /** The jumps, in the order of their links. */
    readonly jumps: readonly StepJumpNode<L>[]
}

/** A jump laid out: its box's top-left corner in the canvas frame, and its connector from its source's right side into its `in` port, with its words. */
export interface JumpPlace<L extends LinkEnds = LinkEnds> extends StepJumpNode<L> {
    readonly position: GraphPosition
    /** The connector's route, in the canvas frame: out of the source's right side (its port there, else its mid-height) across into the jump's left-mid. */
    readonly points: readonly GraphPosition[]
}

/** A step graph laid out with its go-backs (`layoutSteps`): the layout of the graph without them, the split it was laid out from, and each jump's place. */
export interface StepsLaid<L extends LinkEnds> {
    readonly layout: FlowLayout
    readonly split: SplitJumps<L>
    readonly jumps: readonly JumpPlace<L>[]
}
