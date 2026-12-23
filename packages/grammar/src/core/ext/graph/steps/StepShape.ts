"use client"

import { createElement as h, type ReactElement, type ReactNode } from "react"
import { Badge, Icon, Text, type IconSource } from "../../../index.js"
import type { LayoutPort } from "../layout.js"
import { STEP_CARD_GLYPHS } from "../stepCardLook.js"
import { hasTopChip, type StepEditTag, type StepEditTagLabels } from "./slots.js"
import { modeBadge, topSlot, waitingLine, type StepRunStatus, type StepSetupSlots } from "./state.js"
import { hasModeBadge, stepStateTone } from "./stateRules.js"
import { triggersSlot, type StepTriggerSlots } from "./triggers.js"
import { shapeHasPill, STEP_END, STEP_SHAPE, type STEP_SHAPE_PORT, type STEP_SHAPES, stepShapeFrame, stepShapePorts, stepShapeSize } from "./stepShapeSize.js"
export type StepShapeKind = (typeof STEP_SHAPES)[number]

/**
 * What a shape's height depends on (`StepShapeProps`' own fields): its name (up to two lines), its description (`subtitle`, 12/17, up to two lines), the
 * switch's count, the waiting line, the status pill on its top edge and the triggers pill on its bottom edge.
 */
export type StepShapeText = Pick<StepShapeProps, "title" | "subtitle" | "count" | "waiting" | "status" | "tags" | "tagLabels" | "mode" | "modeLabels" | "triggers" | "triggerLabel">
export type StepShapePortId = (typeof STEP_SHAPE_PORT)[keyof typeof STEP_SHAPE_PORT]

/** A shape's port: its id, the side it stands on and its point on the node (top-left 0,0), the same `LayoutPort` `layoutLayered` takes. */
export interface StepShapePort extends LayoutPort {
    readonly id: StepShapePortId
}

export interface StepShapeProps extends StepSetupSlots, StepTriggerSlots {
    readonly shape: StepShapeKind
    /**
     * The step's name ("Đủ hàng?", "Chờ khách cọc"): up to two lines, then cut with an ellipsis (the whole name is its tooltip). An end's `title` is its reason
     * ("Xong", "Bị từ chối"), the small words under its dot.
     */
    readonly title: string
    /** One muted line under the name: the condition of an if, a wait's limit ("tối đa 24 giờ"), a parallel's join words ("gộp: chờ đủ"). */
    readonly subtitle?: string
    /** A switch's count of cases, in the app's words ("3 nhánh"), drawn as a neutral badge. */
    readonly count?: string
    /** The wait's glyph over the default clock. */
    readonly icon?: IconSource
    /**
     * The run view: the state chip centred on the top edge (a diamond's top vertex) and the outline in the state's tone. Left out, the setup view: a
     * neutral outline and no chip.
     */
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
        const k = 22
        const points = [[k, s], [width - k, s], [width - s, height / 2], [width - k, height - s], [k, height - s], [s, height / 2]].map(([x, y]) => `${String(x)},${String(y)}`).join(" ")
        return h("polygon", { className: "starci-step-shape-line", points })
    }
    // A parallel's rectangle has square corners; a wait's pill is fully round.
    const radius = shape === "parallel" ? 2 : height / 2 - s
    return h("rect", { className: "starci-step-shape-line", x: s, y: s, width: width - 2 * s, height: height - 2 * s, rx: radius, ry: radius })
}

/** The ports a canvas puts its handles at, the app's through `renderPort`. */
const ports = (shape: StepShapeKind, renderPort: StepShapeProps["renderPort"], text?: StepShapeText): ReactNode =>
    renderPort === undefined ? null : stepShapePorts(shape, text).map((port) => h("span", { key: port.id, className: "starci-step-shape-port", "data-port": port.id, style: { insetInlineStart: port.at?.x, insetBlockStart: port.at?.y } }, renderPort(port)))

/**
 * An end: the final state of a state machine, a filled dark dot inside a ring at the box's top-mid (`STEP_END`), and its reason (`title`) as one caption
 * line under it, centred, cut with an ellipsis. No chip and no mode badge: an end does not run. A step the run did not reach is `dimmed`; the selection
 * rings it in the accent.
 */
const endShape = ({ title, dimmed, isSelected, isFlashing, renderPort }: StepShapeProps): ReactElement => {
    const { width, height } = STEP_SHAPE.end
    const { size, ring, dot } = STEP_END
    const c = { x: width / 2, y: size / 2 }
    return h(
        "span",
        {
            className: "starci-step-shape",
            "data-shape": "end",
            "data-dimmed": dimmed === true ? "true" : undefined,
            "data-selected": isSelected === true ? "true" : undefined,
            "data-flash": isFlashing === true ? "true" : undefined,
            style: { inlineSize: width, blockSize: height },
            title,
        },
        h(
            "svg",
            { className: "starci-step-shape-outline", viewBox: `0 0 ${String(width)} ${String(height)}`, "aria-hidden": true },
            h("circle", { className: "starci-step-end-ring", cx: c.x, cy: c.y, r: size / 2 - ring / 2 }),
            h("circle", { className: "starci-step-end-dot", cx: c.x, cy: c.y, r: dot }),
        ),
        h("span", { className: "starci-step-end-reason" }, h(Text, { role: "caption", overflow: "truncate" }, title)),
        ports("end", renderPort),
    )
}

/**
 * One control step of a step graph drawn as its shape (`STEP_SHAPES`): the outline (an SVG in the node's box, so the canvas draws the node borderless at
 * `STEP_SHAPE[shape]`), the name and its line inside, the switch's count, the wait's clock; in the run view the state chip on the top edge and the outline
 * in the state's tone; in the setup view a neutral outline and the optional mode badge and waiting line. Its ports stand at the middles of the box's sides
 * (`stepShapePorts`); the app's handles go there through `renderPort`. Import `@starci/grammar/core/ext/graph.css` once.
 */
export const StepShape = (props: StepShapeProps): ReactElement => {
    const { shape, title, subtitle, count, icon, status, dimmed, isSelected, isFlashing, renderPort } = props
    if (shape === "end") return endShape(props)
    const { width, height } = stepShapeFrame(shape, props)
    const box = stepShapeSize(shape, props)
    const below = box.height - height
    // The description is secondary text (12/17, muted) that wraps to two lines and ends in an ellipsis; the shape grows to hold it (`stepShapeSize`).
    const sub = subtitle === undefined || subtitle === "" ? null : h("span", { className: "starci-step-shape-description", title: subtitle }, h(Text, { role: "caption", tone: "muted", overflow: "clamp-2" }, subtitle))
    return h(
        "span",
        {
            className: "starci-step-shape",
            "data-shape": shape,
            "data-tone": status === undefined ? undefined : stepStateTone(status.state),
            "data-status": hasTopChip(props) ? "true" : undefined,
            "data-state": status?.state,
            "data-dimmed": dimmed === true ? "true" : undefined,
            "data-selected": isSelected === true ? "true" : undefined,
            "data-flash": isFlashing === true ? "true" : undefined,
            "data-triggers": shapeHasPill(shape, props) ? "true" : undefined,
            style: { inlineSize: box.width, blockSize: box.height, ...(below === 0 ? {} : { "--_shape-below": `${String(below)}px` }) },
            title,
        },
        h("svg", { className: "starci-step-shape-outline", viewBox: `0 0 ${String(width)} ${String(height)}`, "aria-hidden": true }, outline(shape, width, height)),
        topSlot(props),
        h(
            "span",
            { className: "starci-step-shape-body" },
            shape === "wait" ? h("span", { className: "starci-step-shape-glyph", "aria-hidden": true }, h(Icon, { source: icon ?? STEP_CARD_GLYPHS.wait, usage: "text" })) : null,
            h(
                "span",
                { className: "starci-step-shape-text" },
                h("span", { className: "starci-step-shape-name" }, h(Text, { role: "label.item", overflow: "clamp-2" }, title)),
                sub,
                count === undefined || count === "" ? null : h("span", { className: "starci-step-shape-count" }, h(Badge, { tone: "neutral" }, count)),
                waitingLine(props),
                // The mode badge is the body's footer row, inside the outline (rule 3).
                hasModeBadge(props) ? h("span", { className: "starci-step-shape-foot" }, modeBadge(props)) : null,
            ),
        ),
        triggersSlot(props),
        ports(shape, renderPort, props),
    )
}
