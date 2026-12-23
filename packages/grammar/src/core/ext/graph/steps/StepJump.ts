"use client"

import { createElement as h, type ReactElement, type ReactNode } from "react"
import { Icon, IconTile, Text, type IconSource } from "../../../index.js"
import { layoutLayered } from "../layered.js"
import { estimateLabel, portKey, type FlowLayout, type LayoutPort, type LinkEnds, type Measure, type SizedNode } from "../layout.js"
import type { GraphPosition } from "../types.js"
import { STEP_CARD } from "../stepCardSize.js"
import { CornerUpLeft } from "./glyphs.js"
import { straightenSteps } from "./straighten.js"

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

/** The side of its source a jump stands on: `EAST` (the right, unless a forward side road leaves there) or `WEST` (the left). */
export type JumpSide = "EAST" | "WEST"

/**
 * The one port of a jump: `in` at the middle of the side that faces its source, where its connector ends: its left-mid for a jump on its source's right
 * (`side` `EAST`, the default), its right-mid for one on the left. A jump has no way out.
 */
export const stepJumpPorts = (side: JumpSide = "EAST"): readonly LayoutPort[] =>
    side === "EAST" ? [{ id: "in", side: "WEST", at: { x: 0, y: STEP_JUMP.height / 2 } }] : [{ id: "in", side: "EAST", at: { x: STEP_JUMP.width, y: STEP_JUMP.height / 2 } }]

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

/** The pill of a connector's words (`StepWire`'s: the measured words less the measure's padding, plus 8 each side) and 8 clear on each side of it. */
const connectorOf = (label: string | undefined, measure: Measure): number =>
    label === undefined || label === "" ? STEP_JUMP.connector : Math.max(STEP_JUMP.connector, measure(label).width - 20 + 16 + 16)

/**
 * Takes a step graph's back links out (owner 2026-12-02, final): each back link (`options.isBack`, else its `back` flag) leaves the links, and its source
 * gets an `aside` for its jumps (stacked `STEP_JUMP.gap` apart) and the longest of their connectors, on its right side unless a forward side road leaves
 * there (a wait's timeout, an if's no), then on its left. The source keeps its column and its ports; `placeJumps` reads the asides ELK laid out. Pure.
 * A NodeLoop is no back link (a loop is one compact node). `layoutSteps` runs it with the go-backs its first layout found.
 */
export const splitJumps = <L extends LinkEnds>(nodes: readonly SizedNode[], links: readonly L[], options: SplitJumpsOptions<L> = {}): SplitJumps<L> => {
    const isBack = options.isBack ?? ((link: L): boolean => link.back === true)
    const measure = options.measure ?? estimateLabel
    const byId = new Map(nodes.map((node) => [node.id, node] as const))
    const backs = links.filter((link) => link.source !== link.target && isBack(link))
    const kept = links.filter((link) => !backs.includes(link))
    // A source whose right side a forward road leaves takes its jumps on its left.
    const sideOf = (source: string): JumpSide => {
        const ports = byId.get(source)?.ports ?? []
        const east = new Set(ports.filter((port) => port.side === "EAST").map((port) => port.id))
        return kept.some((link) => link.source === source && link.sourcePort !== undefined && east.has(link.sourcePort)) ? "WEST" : "EAST"
    }
    const jumps: StepJumpNode<L>[] = []
    const asides = new Map<string, { count: number; connector: number; side: JumpSide }>()
    for (const link of backs) {
        const index = links.indexOf(link)
        const room = asides.get(link.source) ?? { count: 0, connector: STEP_JUMP.connector, side: sideOf(link.source) }
        jumps.push({ id: `${JUMP_PREFIX}${link.id ?? `e${String(index)}`}`, targetId: link.target, link, index: room.count, side: room.side })
        asides.set(link.source, { count: room.count + 1, connector: Math.max(room.connector, connectorOf(link.label, measure)), side: room.side })
    }
    const sized = nodes.map((node): SizedNode => {
        const room = asides.get(node.id)
        if (room === undefined) return node
        return { ...node, aside: { width: room.connector + STEP_JUMP.width, height: room.count * STEP_JUMP.height + (room.count - 1) * STEP_JUMP.gap, side: room.side } }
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

/** Where a jump's connector leaves its source: its jump side, at the link's own port when it stands on that side, else at the mid-height (canvas frame). */
const exitOf = <L extends LinkEnds>(split: SplitJumps<L>, layout: FlowLayout, jump: StepJumpNode<L>): GraphPosition | undefined => {
    const { link } = jump
    const box = layout.boxes[link.source]
    const node = split.nodes.find((item) => item.id === link.source)
    if (box === undefined || node === undefined) return undefined
    const corner = cornerOf(split.nodes, layout, node.id)
    const port = link.sourcePort === undefined ? undefined : node.ports?.find((item) => item.id === link.sourcePort)
    const at = port?.side === jump.side ? (layout.ports[portKey(node.id, port.id)] ?? port.at) : undefined
    return { x: jump.side === "EAST" ? corner.x + box.width : corner.x, y: Math.round(corner.y + (at?.y ?? box.height / 2)) }
}

/**
 * Where each jump stands once `layoutLayered` laid out `split.nodes` and `split.links`: in its source's aside, where ELK put it (an outside node label: ELK
 * reserved the room, so no node, edge or label is in it), against the aside's far end. A source's lone jump stands level with its connector's start, so the
 * connector is one straight run; several stack down the aside and their connectors step half way. Draw the connector with `StepWire` (its words the
 * link's `label`) and the jump with `StepJump` at `position`, its `side`.
 */
export const placeJumps = <L extends LinkEnds>(split: SplitJumps<L>, layout: FlowLayout): readonly JumpPlace<L>[] => {
    const counts = new Map<string, number>()
    for (const jump of split.jumps) counts.set(jump.link.source, (counts.get(jump.link.source) ?? 0) + 1)
    return split.jumps.flatMap((jump): JumpPlace<L>[] => {
        const room = layout.asides?.[jump.link.source]
        const from = exitOf(split, layout, jump)
        if (room === undefined || from === undefined) return []
        const top = counts.get(jump.link.source) === 1 ? from.y - STEP_JUMP.height / 2 : room.y + jump.index * (STEP_JUMP.height + STEP_JUMP.gap)
        const position = { x: jump.side === "EAST" ? room.x + room.width - STEP_JUMP.width : room.x, y: Math.round(top) }
        const to = { x: jump.side === "EAST" ? position.x : position.x + STEP_JUMP.width, y: position.y + STEP_JUMP.height / 2 }
        const middle = Math.round((from.x + to.x) / 2)
        const points = from.y === to.y ? [from, to] : [from, { x: middle, y: from.y }, { x: middle, y: to.y }, to]
        return [{ ...jump, position, points }]
    })
}

/** A step graph laid out with its go-backs (`layoutSteps`): the layout of the graph without them, the split it was laid out from, and each jump's place. */
export interface StepsLaid<L extends LinkEnds> {
    readonly layout: FlowLayout
    readonly split: SplitJumps<L>
    readonly jumps: readonly JumpPlace<L>[]
}

/**
 * THE LAYOUT OF A STEP GRAPH WITH ITS GO-BACKS (owner 2026-12-02, final: "fix the algorithm at its root"), top-down in the step density. The LAYOUT decides
 * what goes back, never a separate walk: a first ELK run over every link breaks the cycles by the declared order of the steps (MODEL_ORDER, the nodes in
 * the order given) and every link whose target then stands above its source (its middle higher) and that closes a cycle is a go-back. Those leave the graph (`splitJumps`), each
 * source keeps room for its jumps beside it, and a second run lays out what remains: a graph with no cycle, so no edge goes up, every edge into a step meets
 * its one in-port in one trunk (mergeEdges), every word is an inline ELK label and every jump stands in room ELK reserved. One run when nothing goes back.
 * Then `straightenSteps` draws every forward road again straight or with one bend between the four ports of its two steps (owner 2026-12-07).
 */
export const layoutSteps = async <L extends LinkEnds>(nodes: readonly SizedNode[], links: readonly L[], options: { readonly measure?: Measure } = {}): Promise<StepsLaid<L>> => {
    const settings = { direction: "TB", density: "steps", ...(options.measure === undefined ? {} : { measure: options.measure }) } as const
    const first = await layoutLayered(nodes, links, { ...settings, cycles: "MODEL_ORDER" })
    // A road back closes a cycle: its target leads on to its source. An edge MODEL_ORDER turned that closes none (a road into an end declared early) stays
    // a forward road, which the second run (cycles DEPTH_FIRST, on a graph with no cycle left) never turns.
    const next = new Map<string, string[]>()
    for (const link of links) next.set(link.source, [...(next.get(link.source) ?? []), link.target])
    const leadsTo = (from: string, to: string): boolean => {
        const seen = new Set<string>()
        const stack = [from]
        for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
            if (at === to) return true
            if (seen.has(at)) continue
            seen.add(at)
            stack.push(...(next.get(at) ?? []))
        }
        return false
    }
    const middle = (id: string): number | undefined => {
        const box = first.boxes[id]
        return box === undefined ? undefined : cornerOf(nodes, first, id).y + box.height / 2
    }
    const upward = links.filter((link) => {
        const from = middle(link.source)
        const to = middle(link.target)
        return link.source !== link.target && from !== undefined && to !== undefined && to < from
    })
    const back = new Set(upward.filter((link) => leadsTo(link.target, link.source)))
    const split = splitJumps(nodes, links, { isBack: (link) => back.has(link), ...(options.measure === undefined ? {} : { measure: options.measure }) })
    // The first run stands only when nothing in it went up; else the graph without its roads back is laid out again, with no cycle to turn.
    const laid = upward.length === 0 ? first : await layoutLayered(split.nodes, split.links, settings)
    // Every forward road drawn again as one straight run or one L between the four ports of its steps, its arrow on the target's chip (owner 2026-12-07).
    const layout = straightenSteps(split.nodes, split.links, laid)
    return { layout, split, jumps: placeJumps(split, layout) }
}
