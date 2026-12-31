"use client"

import { createElement as h, type ReactElement, type ReactNode } from "react"
import { Text, type IconSource } from "../../../index.js"
import type { LayoutPort } from "../layout.js"
import type { StepCardActivity } from "../StepCard.js"
import { STEP_CARD_GLYPHS } from "../stepCardLook.js"
import type { StepGiven } from "./given.js"
import type { StepEditTag, StepEditTagLabels } from "./slots.js"
import { modeBadge, rowState, topSlot, type StepRunStatus, type StepSetupSlots } from "./state.js"
import { stepStateTone } from "./stateRules.js"
import { stepRow } from "./stepRow.js"
import { triggersSlot, type StepTriggerSlots } from "./triggers.js"
import { shapeHasPill, shapeLine, STEP_END, STEP_SHAPE_CUT, type STEP_SHAPE_PORT, type STEP_SHAPES, stepShapeFrame, stepShapePorts, stepShapeSize } from "./stepShapeSize.js"

export type StepShapeKind = (typeof STEP_SHAPES)[number]

/** What a shape's size depends on (`StepShapeProps`' own fields): the canvas passes the props it draws the shape with. */
export type StepShapeText = Pick<StepShapeProps, "title" | "subtitle" | "count" | "state" | "people" | "mode" | "modeLabels" | "triggers" | "triggerLabel" | "width" | "isStacked" | "status" | "tags">
export type StepShapePortId = (typeof STEP_SHAPE_PORT)[keyof typeof STEP_SHAPE_PORT]

/** A shape's port: its id, the side it stands on and its point on the node (top-left 0,0), the same `LayoutPort` `layoutLayered` takes. */
export interface StepShapePort extends LayoutPort {
    readonly id: StepShapePortId
}

export interface StepShapeProps extends StepSetupSlots, StepTriggerSlots, StepGiven {
    readonly shape: StepShapeKind
    /** The width of the column the layout gave the step (`layoutSteps`): a wait takes it whole, another shape never goes past it. */
    readonly width?: number
    /** A wait's words stand under the tile and what is at the row's end, because those of a step beside it do (`StepsLaid.stacked`); left out, only when they have no room there. */
    readonly isStacked?: boolean
    /** The step's name ("In stock?"): up to two lines, then an ellipsis (the whole name is its tooltip). An end's is its reason ("Declined"), under its dot. */
    readonly title: string
    /** One muted line under the name: what an if reads, how long a wait lasts, how a parallel's branches meet. */
    readonly subtitle?: string
    /** A switch's count of ways, the app's words ("3 ways"), before its line. */
    readonly count?: string
    /** The wait's glyph over the default clock. */
    readonly icon?: IconSource
    /** Where the run is at a wait: its tile takes the state's soft pair, as a card's does. */
    readonly activity?: StepCardActivity
    /** The run's state at this step: on the top edge (a diamond's top vertex), and the outline in its tone. Left out, a plain outline. */
    readonly status?: StepRunStatus
    /** The editor's edit tags: ONE shown, by priority `problem`, `changed`, `new`, in the same top slot as `status` (rule 7; `status` wins). */
    readonly tags?: readonly StepEditTag[]
    /** The words of the edit tags, the app's. Required to draw a tag. */
    readonly tagLabels?: StepEditTagLabels
    /** A step the run did not reach or did not take: the whole shape fades. */
    readonly dimmed?: boolean
    /** The canvas's selection: a 2px outline in the accent and a soft tint. */
    readonly isSelected?: boolean
    /** The app's handle at a port (an xyflow `Handle` with the port's id), drawn at the port's point; the shape itself draws none. */
    readonly renderPort?: (port: StepShapePort) => ReactNode
    /** The canvas's flash (`STEP_FLASH_MS`): a jump landed here, so the outline pulses once in the accent to show the reader where. */
    readonly isFlashing?: boolean
}

/** The outline of each shape as one SVG path in its box, the stroke kept inside by half its width. */
const outline = (shape: StepShapeKind, width: number, height: number): ReactElement => {
    const s = 1
    if (shape === "if") {
        const points = `${String(width / 2)},${String(s)} ${String(width - s)},${String(height / 2)} ${String(width / 2)},${String(height - s)} ${String(s)},${String(height / 2)}`
        return h("polygon", { className: "starci-step-shape-line", points })
    }
    if (shape === "switch") {
        const k = STEP_SHAPE_CUT.switch
        const points = [[k, s], [width - k, s], [width - s, height / 2], [width - k, height - s], [k, height - s], [s, height / 2]].map(([x, y]) => `${String(x)},${String(y)}`).join(" ")
        return h("polygon", { className: "starci-step-shape-line", points })
    }
    return h("rect", { className: "starci-step-shape-line", x: s, y: s, width: width - 2 * s, height: height - 2 * s, rx: 4, ry: 4 })
}

/** The ports a canvas puts its handles at, the app's through `renderPort`. */
const ports = (shape: StepShapeKind, renderPort: StepShapeProps["renderPort"], text?: StepShapeText): ReactNode =>
    renderPort === undefined ? null : stepShapePorts(shape, text).map((port) => h("span", { key: port.id, className: "starci-step-shape-port", "data-port": port.id, style: { insetInlineStart: port.at?.x, insetBlockStart: port.at?.y } }, renderPort(port)))

/** The facts every shape carries on its root, which its stylesheet reads. */
const factsOf = ({ shape, title, status, dimmed, isSelected, isFlashing }: StepShapeProps): Record<string, string | undefined> => ({
    className: "starci-step-shape",
    "data-shape": shape,
    "data-tone": status === undefined ? undefined : stepStateTone(status.state),
    "data-state": status?.state,
    "data-dimmed": dimmed === true ? "true" : undefined,
    "data-selected": isSelected === true ? "true" : undefined,
    "data-flash": isFlashing === true ? "true" : undefined,
    title,
})

/** An end: the dot inside its ring at the box's top-mid and its reason under it. No state and no mode: an end does not run. */
const endShape = (props: StepShapeProps): ReactElement => {
    const { width, height } = stepShapeFrame("end", props)
    const { size, ring, dot } = STEP_END
    const c = { x: width / 2, y: size / 2 }
    return h(
        "span",
        { ...factsOf(props), style: { inlineSize: width, blockSize: height } },
        h(
            "svg",
            { className: "starci-step-shape-outline", viewBox: `0 0 ${String(width)} ${String(height)}`, "aria-hidden": true },
            h("circle", { className: "starci-step-end-ring", cx: c.x, cy: c.y, r: size / 2 - ring / 2 }),
            h("circle", { className: "starci-step-end-dot", cx: c.x, cy: c.y, r: dot }),
        ),
        h("span", { className: "starci-step-end-reason" }, h(Text, { role: "caption", overflow: "truncate" }, props.title)),
        ports("end", props.renderPort, props),
    )
}

/** A wait: the row of a card with round ends, its clock (or its glyph, or its provider's logo) in the tile. */
const waitShape = (props: StepShapeProps): ReactElement => {
    const { width, height } = stepShapeFrame("wait", props)
    return h("span", { ...factsOf(props), style: { inlineSize: width, blockSize: height } }, topSlot(props), stepRow(props, props.icon ?? STEP_CARD_GLYPHS.wait), ports("wait", props.renderPort, props))
}

/**
 * Use when a step of a workflow graph decides, forks, waits or ends (`STEP_SHAPES`); not when it acts: `StepCard`; when it repeats: `LoopNode`.
 *
 * The step drawn as its shape at `stepShapeSize`: the outline, the name over one muted line inside it, the short state and how it runs under them; in a run
 * the state on the top edge and the outline in its tone. The canvas draws the node borderless; the app's handles stand at `stepShapePorts` through
 * `renderPort`. Import `@starci/grammar/core/ext/graph.css` once.
 */
export const StepShape = (props: StepShapeProps): ReactElement => {
    const { shape, title, renderPort } = props
    if (shape === "end") return endShape(props)
    if (shape === "wait") return waitShape(props)
    const { width, height } = stepShapeFrame(shape, props)
    const box = stepShapeSize(shape, props)
    const below = box.height - height
    const line = shapeLine(props)
    return h(
        "span",
        { ...factsOf(props), style: { inlineSize: box.width, blockSize: box.height, ...(below === 0 ? {} : { "--_shape-below": `${String(below)}px` }) } },
        h("svg", { className: "starci-step-shape-outline", viewBox: `0 0 ${String(width)} ${String(height)}`, "aria-hidden": true }, outline(shape, width, height)),
        topSlot(props),
        h(
            "span",
            { className: "starci-step-shape-words" },
            h("span", { className: "starci-step-row-name" }, h(Text, { role: "label.item", overflow: "clamp-2" }, title)),
            line === "" ? null : h("span", { className: "starci-step-row-line", title: line }, h(Text, { role: "caption", tone: "muted", overflow: "clamp-2" }, line)),
            rowState(props),
            modeBadge(props),
        ),
        shapeHasPill(shape, props) ? h("span", { className: "starci-step-shape-foot" }, triggersSlot(props)) : null,
        ports(shape, renderPort, props),
    )
}
