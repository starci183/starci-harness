"use client"

import { createElement as h, type ReactElement, type ReactNode } from "react"
import { Badge, Icon, Text, type IconSource } from "../../../index.js"
import type { LayoutPort } from "../layout.js"
import { STEP_CARD_GLYPHS } from "../StepCard.js"
import { STEP_PILL, linesOf, stepTextWidth, type TextWidth } from "../stepCardSize.js"
import { hasTopChip, type StepEditTag, type StepEditTagLabels } from "./slots.js"
import { hasModeBadge, modeBadge, stepStateTone, topSlot, waitingLine, type StepRunStatus, type StepSetupSlots } from "./state.js"
import { triggersSlot, triggersWords, type StepTriggerSlots } from "./triggers.js"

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
export type StepShapeKind = (typeof STEP_SHAPES)[number]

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

/**
 * What a shape's height depends on (`StepShapeProps`' own fields): its name (up to two lines), its description (`subtitle`, 12/17, up to two lines), the
 * switch's count, the waiting line, the status pill on its top edge and the triggers pill on its bottom edge.
 */
export type StepShapeText = Pick<StepShapeProps, "title" | "subtitle" | "count" | "waiting" | "status" | "tags" | "tagLabels" | "mode" | "modeLabels" | "triggers" | "triggerLabel">

/** The room across a shape's description: a diamond's middle 60%, a hexagon less its points, a wait less its clock, a rectangle less its insets. */
const SHAPE_ACROSS: Readonly<Record<StepShapeKind, number>> = { if: 117, switch: 148, parallel: 172, wait: 140, end: 160 }

/** Whether a shape draws a triggers pill: not an end (an end is entered by a run, never by a trigger), and only when `triggers` > 0 with the app's words. */
const shapeHasPill = (shape: StepShapeKind, text: StepShapeText | undefined): boolean => shape !== "end" && triggersWords(text) !== undefined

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
export type StepShapePortId = (typeof STEP_SHAPE_PORT)[keyof typeof STEP_SHAPE_PORT]

/** A shape's port: its id, the side it stands on and its point on the node (top-left 0,0), the same `LayoutPort` `layoutLayered` takes. */
export interface StepShapePort extends LayoutPort {
    readonly id: StepShapePortId
}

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
