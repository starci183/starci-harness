"use client"

import { createElement as h, type ReactElement, type ReactNode } from "react"
import { Icon, IconTile, Text, type IconSource } from "../../../index.js"
import { estimateLabel, portKey, type Box, type FlowLayout, type LayoutPort, type LinkEnds, type Measure, type SizedNode } from "../layout.js"
import type { GraphPosition } from "../types.js"
import { STEP_CARD } from "../StepCard.js"
import { CornerUpLeft } from "./glyphs.js"

/**
 * THE JUMP of a step graph (owner 2026-12-02, final): a road that goes back to an earlier step and is no loop (a wait's timeout returning to a Studio
 * step, a refusal sent back to the draft) is never drawn as a long wire running back up round the graph. Its source keeps its place in the main column;
 * a short horizontal connector leaves the source's right side, the road's words on it, into a small jump node: the target's small tile and its title
 * (muted, one line) over a small bordered "back" button with the return glyph. Pressing the button or the node fires `onJump(targetId)`, and the app pans
 * to the target, selects it and flashes its frame (`isFlashing` of `StepCard`'s frame, `StepShape`, `LoopNode`). Nothing is drawn on the target: the app
 * lists the ways back in the target's drawer, and selecting the target highlights its jumps (`isHighlighted`).
 *
 * The box of a jump: two thirds of a card's width, the tile row and the button row.
 */
export const STEP_JUMP = { width: Math.round(STEP_CARD.width * 0.68), height: 72, connector: 48, gap: 12 } as const

/** The id prefix `splitJumps` gives a jump: `jump:<link id>`. */
export const JUMP_PREFIX = "jump:"

/** The one port of a jump: `in` at its left-mid (`WEST`), where the connector from its source's right side ends. A jump has no way out. */
export const stepJumpPorts = (): readonly LayoutPort[] => [{ id: "in", side: "WEST", at: { x: 0, y: STEP_JUMP.height / 2 } }]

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
    /** The app's handle at its port (`StepPort`, or an xyflow `Handle` with the port's id `in`). */
    readonly renderPort?: (port: LayoutPort) => ReactNode
}

/**
 * A jump node, drawn at `STEP_JUMP`: the card border and radius on the surface, the target's small tile and title, the bordered back button with the return
 * glyph. The whole node presses (`nodrag nopan`, so a press never drags the canvas); the button is the keyboard's stop.
 */
export const StepJump = ({ targetId, title, icon, times, backLabel, onJump, run, isHighlighted, renderPort }: StepJumpProps): ReactElement => {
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
            h(IconTile, { source: icon ?? CornerUpLeft, tone: "neutral", size: "item" }),
            h("span", { className: "starci-step-jump-title" }, h(Text, { role: "caption", overflow: "truncate" }, words)),
        ),
        // The button's press bubbles to the node's one handler.
        h(
            "button",
            { type: "button", className: "starci-step-jump-back", "aria-label": `${backLabel}: ${title}` },
            h("span", { className: "starci-step-jump-glyph", "aria-hidden": true }, h(Icon, { source: CornerUpLeft, usage: "text" })),
            h(Text, { role: "label.field", overflow: "truncate" }, backLabel),
        ),
        renderPort === undefined ? null : stepJumpPorts().map((port) => h("span", { key: port.id, className: "starci-step-shape-port", style: { insetInlineStart: port.at?.x, insetBlockStart: port.at?.y } }, renderPort(port))),
    )
}

/** A jump `splitJumps` made: its id, the step it goes back to, the back link it stands for (the app's, as given) and its place in its source's stack. */
export interface StepJumpNode<L extends LinkEnds = LinkEnds> {
    readonly id: string
    readonly targetId: string
    readonly link: L
    /** Its place among the jumps of its source, top to bottom (0 for the first). */
    readonly index: number
}

export interface SplitJumpsOptions<L extends LinkEnds> {
    /**
     * Which links go back to an earlier step. Left out: a link flagged `back` (`LinkEnds.back`), or one the walk from the starts (the nodes no link
     * enters, in the order given) meets as a back edge (its target is still open on the walk: an ancestor of its source).
     */
    readonly isBack?: (link: L) => boolean
    /** Measures a connector's words, so the connector is long enough to hold their pill (default `estimateLabel`; a canvas passes `measureLabel`). */
    readonly measure?: Measure
}

export interface SplitJumps<L extends LinkEnds> {
    /** The nodes, each source of a jump with the `aside` its jumps and their connectors need beside its right side. No node is added. */
    readonly nodes: readonly SizedNode[]
    /** The links without the back links: the layout never sees a road back. */
    readonly links: readonly L[]
    /** The jumps, in the order of their links. */
    readonly jumps: readonly StepJumpNode<L>[]
}

/** The back links a walk from the starts meets: a link into a node still open on the walk (depth first, links in the order given). */
const walkBack = <L extends LinkEnds>(nodes: readonly SizedNode[], links: readonly L[]): ReadonlySet<L> => {
    const out = new Map<string, L[]>()
    for (const link of links) out.set(link.source, [...(out.get(link.source) ?? []), link])
    const entered = new Set(links.map((link) => link.target))
    const state = new Map<string, "open" | "done">()
    const back = new Set<L>()
    const visit = (id: string): void => {
        state.set(id, "open")
        for (const link of out.get(id) ?? []) {
            const seen = state.get(link.target)
            if (seen === "open") back.add(link)
            else if (seen === undefined) visit(link.target)
        }
        state.set(id, "done")
    }
    // The starts first, then any node a cycle alone reaches, so every link is met once.
    for (const node of [...nodes.filter((item) => !entered.has(item.id)), ...nodes]) if (!state.has(node.id)) visit(node.id)
    return back
}

/** The pill of a connector's words (`StepWire`'s: the measured words less the measure's padding, plus 8 each side) and 8 clear on each side of it. */
const connectorOf = (label: string | undefined, measure: Measure): number =>
    label === undefined || label === "" ? STEP_JUMP.connector : Math.max(STEP_JUMP.connector, measure(label).width - 20 + 16 + 16)

/**
 * Takes a step graph's back links out before `layoutLayered` (owner 2026-12-02, final): each back link (`options.isBack`, else its `back` flag or the
 * walk's back edge) leaves the links, and its source gets an `aside` beside its right side for its jumps (stacked `STEP_JUMP.gap` apart) and the longest
 * of their connectors. The source keeps its column and its ports, so the main road stays one straight column; `placeJumps` reads the laid-out asides.
 * Pure: the given arrays are not changed. A NodeLoop is no back link (a loop is one compact node), so a step graph that has one keeps it.
 */
export const splitJumps = <L extends LinkEnds>(nodes: readonly SizedNode[], links: readonly L[], options: SplitJumpsOptions<L> = {}): SplitJumps<L> => {
    const walked = options.isBack === undefined ? walkBack(nodes, links) : undefined
    const isBack = options.isBack ?? ((link: L): boolean => link.back === true || walked?.has(link) === true)
    const measure = options.measure ?? estimateLabel
    const jumps: StepJumpNode<L>[] = []
    const asides = new Map<string, { count: number; connector: number }>()
    const kept = links.filter((link, index) => {
        if (!isBack(link)) return true
        const room = asides.get(link.source) ?? { count: 0, connector: STEP_JUMP.connector }
        jumps.push({ id: `${JUMP_PREFIX}${link.id ?? `e${String(index)}`}`, targetId: link.target, link, index: room.count })
        asides.set(link.source, { count: room.count + 1, connector: Math.max(room.connector, connectorOf(link.label, measure)) })
        return false
    })
    const sized = nodes.map((node): SizedNode => {
        const room = asides.get(node.id)
        if (room === undefined) return node
        const aside: Box = { width: room.connector + STEP_JUMP.width, height: room.count * STEP_JUMP.height + (room.count - 1) * STEP_JUMP.gap }
        return { ...node, aside }
    })
    return { nodes: sized, links: kept, jumps }
}

/** A jump laid out: its box's top-left corner in the canvas frame, and its connector from its source's right side into its `in` port, with its words. */
export interface JumpPlace<L extends LinkEnds = LinkEnds> extends StepJumpNode<L> {
    readonly position: GraphPosition
    /** The connector's route, in the canvas frame: out of the source's right side (its port there, else its mid-height) across into the jump's left-mid. */
    readonly points: readonly GraphPosition[]
}

/** The top-left corner of a node in the canvas frame (a layout position is inside its container). */
const cornerOf = (nodes: readonly SizedNode[], layout: FlowLayout, id: string): GraphPosition => {
    const parents = new Map(nodes.map((node) => [node.id, node.parentId] as const))
    let x = 0
    let y = 0
    for (let at: string | undefined = id; at !== undefined; at = parents.get(at)) {
        x += layout.positions[at]?.x ?? 0
        y += layout.positions[at]?.y ?? 0
    }
    return { x, y }
}

/** Where a jump's connector leaves its source: the right side, at the link's own port when it stands there, else at the mid-height (canvas frame). */
const exitOf = <L extends LinkEnds>(split: SplitJumps<L>, layout: FlowLayout, link: L): GraphPosition | undefined => {
    const box = layout.boxes[link.source]
    const node = split.nodes.find((item) => item.id === link.source)
    if (box === undefined || node === undefined) return undefined
    const corner = cornerOf(split.nodes, layout, node.id)
    const port = link.sourcePort === undefined ? undefined : node.ports?.find((item) => item.id === link.sourcePort)
    const at = port?.side === "EAST" ? (layout.ports[portKey(node.id, port.id)] ?? port.at) : undefined
    return { x: corner.x + box.width, y: Math.round(corner.y + (at?.y ?? box.height / 2)) }
}

/**
 * Where each jump stands once `layoutLayered` laid out `split.nodes` and `split.links`: right-aligned in its source's aside. A source's lone jump stands
 * level with its connector's start (the link's own port on the source's right side, else the mid-height), so the connector is one straight run; several
 * stack in order down the aside and their connectors step half way. Draw the connector with `StepWire` (its words the link's `label`) and the jump with
 * `StepJump` at `position`.
 */
export const placeJumps = <L extends LinkEnds>(split: SplitJumps<L>, layout: FlowLayout): readonly JumpPlace<L>[] => {
    const counts = new Map<string, number>()
    for (const jump of split.jumps) counts.set(jump.link.source, (counts.get(jump.link.source) ?? 0) + 1)
    return split.jumps.flatMap((jump): JumpPlace<L>[] => {
        const room = layout.asides?.[jump.link.source]
        const from = exitOf(split, layout, jump.link)
        if (room === undefined || from === undefined) return []
        const top = counts.get(jump.link.source) === 1 ? from.y - STEP_JUMP.height / 2 : room.y + jump.index * (STEP_JUMP.height + STEP_JUMP.gap)
        const position = { x: room.x + room.width - STEP_JUMP.width, y: Math.round(top) }
        const to = { x: position.x, y: position.y + STEP_JUMP.height / 2 }
        const middle = Math.round((from.x + to.x) / 2)
        const points = from.y === to.y ? [from, to] : [from, { x: middle, y: from.y }, { x: middle, y: to.y }, to]
        return [{ ...jump, position, points }]
    })
}
