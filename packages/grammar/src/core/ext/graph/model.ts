import { FLOW_NODE_HEIGHT, NODE_WIDTH, type Insets, type LayoutPort, type LinkEnds, type PortSide, type SizedNode } from "./layout.js"
import { STYLE_RANK } from "./shared/overlap.js"
import { edgeStyleOf, normalizeKind, normalizeStatus, type EdgeStyle } from "./shared/status.js"
import type { FlowNode, FlowPort, FlowShape, FlowStatus, GraphDirection, GraphEdge, GraphEdgeKind } from "./types.js"
import { stepCardHeight, stepRowHeight } from "./stepCardSize.js"

/**
 * How a `FlowGraph` is laid out. `spine` (default): the longest run of plain and "yes" steps is one straight centred column, side roads stand in columns to
 * its right, every edge attaches at the middle of a side with the fewest bends (`spine.ts`). `layered`: ELK's layered layout, left to right or top to
 * bottom (`layout.ts`).
 */
export type FlowLayoutMode = "spine" | "layered"

/** What a card draws beyond the 60px row: a row of chips, an agent row, a row of ports along the bottom (`TB`) or a column of them down the end side (`LR`). */
export const CHIP_ROW = 24
export const AGENT_ROW = 20
export const PORT_ROW_TB = 32
export const PORT_PITCH_LR = 28
/** A card with a column of ports down its end side (LR) is wider by that column. */
export const PORT_COLUMN = 96
export const DIAMOND_WIDTH = 176
export const DIAMOND_HEIGHT = 104
export const CONTAINER_HEAD = 48
export const CONTAINER_PAD = 24
/** A frame that holds a loop's back edge keeps a gutter on each side for the line and its label: the line is 40px in from the frame. */
export const BACK_GUTTER = 56
export const NOTE_ROW = 24
/** The pitch of the exits down a loop frame: room for a 22px label and a fixed gap; a port's y is where its edge leaves. */
export const EXIT_PITCH = 44

export interface ResolvedPort extends FlowPort {
    readonly side: PortSide
}

export interface ResolvedEdge {
    readonly id: string
    readonly edge: GraphEdge
    readonly style: EdgeStyle
    /** The port it leaves from, when it leaves from one. */
    readonly port: ResolvedPort | undefined
    /** An untaken branch of a decision: it carries the "skipped" words. */
    readonly branchSkipped: boolean
    /** What the edge means (its own `kind`, else read from the edge): its look and, in the spine layout, the sides it attaches to. */
    readonly kind: GraphEdgeKind
    /** The words on the line: its own label (a decision's port label too), and the skipped words of an untaken branch. */
    readonly pill: string | undefined
    /** The glyph before the words (`EdgeMark`): a loop's arrow-path, the check of the case a run took; drawn as an icon, never a character. */
    readonly mark?: EdgeMark | undefined
    /** Whether its ends are cards or diamonds, which have an entry port and a default exit port (a container has neither). */
    readonly sourceIsCard: boolean
    readonly targetIsCard: boolean
    /** Its own words, without the run's (its label or a diamond's port label; none for a note too long for a line), and whether a run can draw it skipped. */
    readonly words?: string | undefined
    readonly mayBeSkipped?: boolean
    /** The ids of the edges drawn as this one: the edges that leave one port for one target (`mergeParallel`); just its own id when it stands alone. */
    readonly merged?: readonly string[]
}

/**
 * The most characters an edge's words have on a line in the layered layout: a branch's name ("yes", "overdue", "not approved"). Longer words are a note (a
 * refusal's reason, "Refused: ..."): the step's status or its drawer says it, never a pill across a line.
 */
export const NOTE_CHARS = 24

/** A two-word cap for the words of edges drawn as one: more, or any note, and the line carries none (the step's drawer lists every outcome). */
const MERGED_WORDS = 2

/**
 * The edges that leave one port of one node for one target (an action's "done", "declined" and "refused" outcomes that all go on to the same step) are
 * drawn as ONE line: each would otherwise be routed on top of the others with its words stacked on it. The line takes the strongest state of its edges
 * (a taken one wins) and the first edge's id; its words are theirs when they are at most two short names ("reply · overdue"), else none.
 */
export const mergeParallel = (items: readonly ResolvedEdge[], skippedLabel?: string): ResolvedEdge[] => {
    const groups = new Map<string, ResolvedEdge[]>()
    for (const item of items) {
        const key = [item.edge.source, item.port?.id ?? "", item.edge.target, item.edge.variant === "back" || item.kind === "loop" ? "back" : ""].join("\u0000")
        groups.set(key, [...(groups.get(key) ?? []), item])
    }
    return [...groups.values()].map((group): ResolvedEdge => {
        const first = group[0] as ResolvedEdge
        if (group.length === 1) return { ...first, merged: [first.id] }
        const strongest = group.reduce((best, item) => ((STYLE_RANK[item.style] ?? 3) > (STYLE_RANK[best.style] ?? 3) ? item : best), first)
        const names = [...new Set(group.flatMap((item) => (item.words === undefined ? [] : [item.words])))]
        const allNamed = group.every((item) => item.words !== undefined)
        const words = allNamed && names.length <= MERGED_WORDS ? names.join(" \u00b7 ") : undefined
        const branchSkipped = group.every((item) => item.branchSkipped)
        const mark: EdgeMark | undefined = first.kind === "loop" ? "loop" : undefined
        const parts = [words, branchSkipped ? skippedLabel : undefined].filter((part): part is string => part !== undefined && part !== "")
        const pill = parts.length === 0 ? (mark === undefined ? undefined : "") : parts.join(" \u00b7 ")
        return { ...strongest, id: first.id, kind: first.kind, port: first.port, branchSkipped, pill, mark, words, mayBeSkipped: group.some((item) => item.mayBeSkipped === true), merged: group.map((item) => item.id) }
    })
}

export interface FlowModel {
    readonly statuses: ReadonlyMap<string, FlowStatus>
    /** The outline each node is drawn in (`shapeOf`). */
    readonly shapes: ReadonlyMap<string, FlowShape>
    readonly ports: ReadonlyMap<string, readonly ResolvedPort[]>
    /** The container each child sits in. */
    readonly parents: ReadonlyMap<string, string>
    readonly sizes: readonly SizedNode[]
    /** The edges the layout routes, with the words each carries (a back edge goes round the others in a lane of its own). */
    readonly links: readonly (LinkEnds & { readonly id: string })[]
    readonly edges: readonly ResolvedEdge[]
}

/**
 * The box of an end (the end dot, `FlowShape` `end`) by direction: top-down the 20 ring at its top-mid with its reason under it (160 by 40, entered at
 * the ring's top); across the ring at its start with its reason after it (160 by 20, entered at the ring's start). Its ports stand at the side middles.
 */
export const FLOW_END: Readonly<Record<GraphDirection, { readonly width: number; readonly height: number }>> = {
    TB: { width: 160, height: 40 },
    LR: { width: 160, height: 20 },
}

export const isDiamond = (node: FlowNode): boolean => node.shape === "diamond" && node.container === undefined

const isBranch = (node: FlowNode): boolean => node.kind === "condition" || node.kind === "switch" || isDiamond(node)

/**
 * The outline a node is drawn in. An end step is always the end dot (`FLOW_END`); a shape the app names wins (and a container is its frame). In the spine layout a node with no shape takes its kind's: a
 * `condition` is a `diamond` (an if) or, with three or more outputs, a `hexagon` (a switch); a `switch` a `hexagon`, a `wait` a `pill`, a `parallel`
 * step a `rect`, a `call` the dashed `call` hexagon, anything else a `card`. The layered layout draws a card unless told.
 */
export const shapeOf = (node: FlowNode, layout: FlowLayoutMode, outputs = node.outputs?.length ?? 0): FlowShape => {
    if (node.container !== undefined) return "card"
    // Every end step is the end dot, in every layout, a card's end too: never a pill or a card that says "end".
    if (node.shape === "end" || normalizeKind(node.kind) === "end" || node.card?.kind === "end") return "end"
    if (node.card !== undefined) return "card"
    if (node.shape !== undefined || layout !== "spine") return node.shape ?? "card"
    const kind = normalizeKind(node.kind)
    if (kind === "condition") return outputs >= 3 ? "hexagon" : "diamond"
    if (kind === "switch") return "hexagon"
    if (kind === "wait") return "pill"
    if (kind === "parallel") return "rect"
    if (kind === "call") return "call"
    return "card"
}

/**
 * The glyph an edge's words carry before them, drawn as a Heroicons outline icon (never a typed character): `loop` the arrow-path of a loop's edge (the
 * glyph alone when it has no words), `check` the check of the case a run took.
 */
export type EdgeMark = "loop" | "check"

/** The room the layout keeps before an edge's words for its mark's 16px icon and its gap, as blank text of the same width (an em and an en space). */
const MARK_ROOM = "\u2003\u2002"

/** The kinds that run on down a column (out of the bottom-mid); every other forward kind turns to the side (out of the right-mid). */
export const MAIN_KINDS: ReadonlySet<GraphEdgeKind> = new Set<GraphEdgeKind>(["ok", "yes", "parallel", "case", "default"])

/**
 * The kind of an edge: its own `kind`; else `loop` for a back edge and `timeout` for a fallback; out of a decision `yes` for its first port and `no` for the
 * others; `parallel` when its source, not a decision, has two or more plain edges out; else `ok`.
 */
export const edgeKindOf = (edge: GraphEdge, source: FlowNode | undefined, port: ResolvedPort | undefined, ports: readonly ResolvedPort[], edges: readonly GraphEdge[], fromSwitch = false): GraphEdgeKind => {
    if (edge.kind !== undefined) return edge.kind
    if (edge.variant === "back") return "loop"
    if (edge.variant === "fallback") return "timeout"
    if (fromSwitch) return port?.isDefault === true ? "default" : "case"
    if (source !== undefined && (isBranch(source) || ports.length > 1)) return port === undefined || ports.indexOf(port) <= 0 ? "yes" : "no"
    const plain = edges.filter((other) => other.source === edge.source && other.kind === undefined && other.variant !== "back" && other.variant !== "fallback")
    return plain.length >= 2 && source?.container === undefined ? "parallel" : "ok"
}

/** A diamond leaves through its vertices: the main branch straight on in the flow (the end vertex), the others turning to the side. */
const DIAMOND_SIDES: Readonly<Record<GraphDirection, readonly PortSide[]>> = {
    LR: ["EAST", "SOUTH", "NORTH"],
    TB: ["SOUTH", "EAST", "WEST"],
}

/** The side the n-th port of a node sits on. */
/** The ports every card and diamond has besides its outputs: the one an edge enters by, and the one an edge with no named port leaves by. */
export const IN_PORT = "\u0001in"
export const OUT_PORT = "\u0001out"
/** The middle of the side under the row (LR) or beside the column (TB) in the layered layout: a back edge leaves by it and enters its target by it. */
export const BACK_OUT_PORT = "\u0001back-out"
export const BACK_IN_PORT = "\u0001back-in"

const BACK_SIDE: Readonly<Record<GraphDirection, PortSide>> = { LR: "SOUTH", TB: "EAST" }

/** The middle of a side of a box (an edge leaves and enters a node only at the middle of one of its four sides, a control step's rows aside). */
export const sideMiddle = (side: PortSide, width: number, height: number): { readonly x: number; readonly y: number } =>
    side === "NORTH" ? { x: width / 2, y: 0 } : side === "EAST" ? { x: width, y: height / 2 } : side === "SOUTH" ? { x: width / 2, y: height } : { x: 0, y: height / 2 }

/**
 * The ports of a card or a diamond in the layered layout (plan B). In at the middle of its start side. Out at the middle of its end side,
 * except a control step (an if, a switch, a loop, a parallel step: one with rows): each row has its own port on the end side at that row's middle (the canvas
 * measures where the row's dot is drawn), its edge goes straight out of it and carries no words (the row says them). A back edge leaves and enters by the middle
 * of the side under the row.
 */
export const layeredPorts = (width: number, height: number, direction: GraphDirection, rows: readonly ResolvedPort[] = [], diamond = false): readonly LayoutPort[] => {
    const out = portSide(false, direction, 0)
    const back = BACK_SIDE[direction]
    return [
        { id: IN_PORT, side: entrySide(direction), at: sideMiddle(entrySide(direction), width, height) },
        ...(rows.length === 0 ? [{ id: OUT_PORT, side: out, at: sideMiddle(out, width, height) }] : rows.map((port, index) => ({ id: port.id, side: port.side, at: portAt(port.side, diamond, index, rows.length, width, height) }))),
        { id: BACK_OUT_PORT, side: back, at: sideMiddle(back, width, height) },
        { id: BACK_IN_PORT, side: back, at: sideMiddle(back, width, height) },
    ]
}

export const portSide = (diamond: boolean, direction: GraphDirection, index: number): PortSide => {
    if (diamond) return DIAMOND_SIDES[direction][index] ?? DIAMOND_SIDES[direction][0] ?? "EAST"
    return direction === "LR" ? "EAST" : "SOUTH"
}

/** The side a node is entered from. */
export const entrySide = (direction: GraphDirection): PortSide => (direction === "LR" ? "WEST" : "NORTH")

/** Where the i-th of n ports of a card or a diamond sits on its node, which draws it there (ELK is told, so the edge leaves from it). */
export const portAt = (side: PortSide, diamond: boolean, index: number, count: number, width: number, height: number): { readonly x: number; readonly y: number } => {
    if (side === "EAST") return { x: width, y: diamond ? height / 2 : 8 + ((index + 0.5) * (height - 16)) / count }
    if (side === "SOUTH") return { x: diamond ? width / 2 : ((index + 0.5) * width) / count, y: height }
    if (side === "NORTH") return { x: width / 2, y: 0 }
    return { x: 0, y: height / 2 }
}

const withSides = (ports: readonly FlowPort[], diamond: boolean, direction: GraphDirection): ResolvedPort[] =>
    ports.map((port, index) => ({ ...port, side: portSide(diamond, direction, index) }))

/** The width of a card: the fixed one, and the port column when its ports stand down its end side. */
export const cardWidth = (portCount: number, direction: GraphDirection): number => (portCount > 0 && direction === "LR" ? NODE_WIDTH + PORT_COLUMN : NODE_WIDTH)

/** The height of a card with its chips, agent and ports. */
export const cardHeight = (node: FlowNode, portCount: number, direction: GraphDirection): number => {
    let height = FLOW_NODE_HEIGHT + (node.chips !== undefined && node.chips.length > 0 ? CHIP_ROW : 0) + (node.agent !== undefined || node.agentName !== undefined ? AGENT_ROW : 0)
    if (portCount > 0) height = direction === "TB" ? height + PORT_ROW_TB : Math.max(height, portCount * PORT_PITCH_LR + 16)
    // a step card is as tall as its words (its name's and its description's real lines), or its rows (`stepCardHeight`)
    if (node.card === undefined) {
        const line = node.wait?.detail ?? node.errorReason ?? node.description
        const text = { title: node.label, width: NODE_WIDTH, ...(line === undefined ? {} : { subtitle: "·" }), ...(node.people === undefined ? {} : { people: node.people }) }
        return height + stepRowHeight(text) - FLOW_NODE_HEIGHT
    }
    const { card } = node
    const subtitle = card.subtitle ?? (normalizeStatus(node.status) === "error" ? node.errorReason : undefined) ?? node.description
    const people = card.people ?? node.people
    const text = {
        title: node.label,
        width: cardWidth(portCount, direction),
        ...(subtitle === undefined ? {} : { subtitle }),
        ...(people === undefined ? {} : { people }),
        ...(card.state === undefined ? {} : { state: card.state }),
        ...(card.mode === undefined ? {} : { mode: card.mode }),
        ...(card.modeLabels === undefined ? {} : { modeLabels: card.modeLabels }),
        ...(card.triggers === undefined ? {} : { triggers: card.triggers }),
        ...(card.triggerLabel === undefined ? {} : { triggerLabel: card.triggerLabel }),
    }
    return Math.max(height, stepCardHeight(card.rows?.length ?? 0, text))
}

/** The room a frame keeps round its children: its header on top and its note at the bottom. An exit has no pill: its words are the label of its edge, outside the frame. */
const containerInsets = (node: FlowNode, hasBack: boolean): Insets => {
    return {
        top: CONTAINER_HEAD,
        left: CONTAINER_PAD + (hasBack ? BACK_GUTTER : 0),
        right: CONTAINER_PAD + (hasBack ? BACK_GUTTER : 0),
        bottom: CONTAINER_PAD + (node.container?.note === undefined ? 0 : NOTE_ROW),
    }
}

/** The least box of a container: its header and padding, and room for its exits on the end edge. */
const containerMinimum = (node: FlowNode, direction: GraphDirection, hasBack: boolean): { readonly width: number; readonly height: number } => {
    const insets = containerInsets(node, hasBack)
    const exits = node.container?.exits?.length ?? 0
    return {
        width: direction === "TB" ? Math.max(NODE_WIDTH, exits * 112 + 32) : NODE_WIDTH,
        height: Math.max(insets.top + insets.bottom + 64, direction === "LR" ? insets.top + exits * PORT_PITCH_LR + 16 : 0),
    }
}

/**
 * What the graph needs of its nodes and edges before it can be laid out and drawn: the status of each node, the output ports (declared, or the labels of a
 * branch's edges), which container holds which node, the size of each box, and each edge with its port, its style and whether it is an untaken branch.
 * An edge is drawn from the run unless it names a variant: it flows while its source runs, waits while its source waits, and when a branch has a taken
 * edge the others (with no variant of their own) are `skipped`.
 */
export const resolveFlow = (nodes: readonly FlowNode[], edges: readonly GraphEdge[], direction: GraphDirection, skippedLabel?: string, layout: FlowLayoutMode = "layered"): FlowModel => {
    const spine = layout === "spine"
    const known = new Set(nodes.map((node) => node.id))
    // A node that says what it waits for is waiting, not running.
    const own = (node: FlowNode): FlowStatus => {
        const status = normalizeStatus(node.status)
        return status === "running" && node.wait !== undefined ? "wait" : status
    }
    const statuses = new Map(nodes.map((node) => [node.id, own(node)] as const))
    const byId = new Map(nodes.map((node) => [node.id, node] as const))
    const usable = edges.filter((edge) => known.has(edge.source) && known.has(edge.target))
    const parents = new Map<string, string>()
    for (const node of nodes) {
        if (node.container === undefined) continue
        for (const child of node.container.childIds) if (known.has(child) && child !== node.id && !parents.has(child)) parents.set(child, node.id)
    }

    // A container that holds the whole of a back edge keeps a gutter for it.
    const backIn = new Set<string>()
    for (const edge of usable) {
        const parent = parents.get(edge.source)
        if (edge.variant === "back" && parent !== undefined && parent === parents.get(edge.target)) backIn.add(parent)
    }
    const hasRun = nodes.some((node) => node.status !== undefined)

    // A container is what its children are, in this order: error, running, wait, done (all of them), in progress (some done), skipped (all), not run.
    const depthOf = (id: string): number => {
        let n = 0
        for (let at = parents.get(id); at !== undefined; at = parents.get(at)) n += 1
        return n
    }
    for (const node of [...nodes].filter((candidate) => candidate.container !== undefined).sort((a, b) => depthOf(b.id) - depthOf(a.id))) {
        const kids = [...parents].filter(([, parent]) => parent === node.id).map(([child]) => statuses.get(child) ?? "todo")
        const has = (status: FlowStatus): boolean => kids.includes(status)
        const derived: FlowStatus = has("error")
            ? "error"
            : has("running")
              ? "running"
              : has("wait")
                ? "wait"
                : kids.length > 0 && kids.every((kid) => kid === "done" || kid === "skipped") && has("done")
                  ? "done"
                  : has("done")
                    ? "running"
                    : kids.length > 0 && kids.every((kid) => kid === "skipped")
                      ? "skipped"
                      : "todo"
        if (derived !== "todo") statuses.set(node.id, derived)
    }

    const ports = new Map<string, readonly ResolvedPort[]>()
    for (const node of nodes) {
        const diamond = isDiamond(node)
        if (node.container !== undefined) {
            if (node.container.exits !== undefined && node.container.exits.length > 0) ports.set(node.id, withSides(node.container.exits, false, direction))
            continue
        }
        if (node.outputs !== undefined && node.outputs.length > 0) ports.set(node.id, withSides(node.outputs, diamond, direction))
        else if (isBranch(node)) {
            const labels: FlowPort[] = []
            for (const edge of usable) {
                if (edge.source !== node.id || edge.variant === "back" || edge.label === undefined || edge.label === "") continue
                if (!labels.some((port) => port.id === edge.label)) labels.push({ id: edge.label, label: edge.label })
            }
            if (labels.length > 0) ports.set(node.id, withSides(labels, diamond, direction))
        }
    }

    const shapes = new Map(nodes.map((node) => [node.id, shapeOf(node, layout, ports.get(node.id)?.length ?? 0)] as const))
    const sizes: SizedNode[] = nodes.map((node) => {
        const own = ports.get(node.id) ?? []
        const parentId = parents.get(node.id)
        const place = parentId === undefined ? {} : { parentId }
        // The spine layout draws no port pill inside a card (a port's words stand on its edge) and routes a loop's back edge itself, so a frame keeps no gutter.
        if (spine) {
            if (node.container !== undefined) return { id: node.id, ...containerMinimum(node, "TB", false), insets: containerInsets(node, false), ...place }
            if (shapes.get(node.id) === "diamond") return { id: node.id, width: DIAMOND_WIDTH, height: DIAMOND_HEIGHT, ...place }
            if (shapes.get(node.id) === "end") return { id: node.id, ...FLOW_END.TB, ...place }
            return { id: node.id, width: NODE_WIDTH, height: cardHeight(node, 0, "TB"), ...place }
        }
        if (node.container !== undefined) return { id: node.id, ...containerMinimum(node, direction, backIn.has(node.id)), insets: containerInsets(node, backIn.has(node.id)), ports: own.map((port, index) => ({ id: port.id, side: port.side, ...(direction === "LR" ? { at: { x: 0, y: CONTAINER_HEAD + 4 + index * EXIT_PITCH + EXIT_PITCH / 3 } } : {}) })), ...place }
        if (shapes.get(node.id) === "end") return { id: node.id, ...FLOW_END[direction], ports: layeredPorts(FLOW_END[direction].width, FLOW_END[direction].height, direction), ...place }
        if (isDiamond(node)) return { id: node.id, width: DIAMOND_WIDTH, height: DIAMOND_HEIGHT, ports: layeredPorts(DIAMOND_WIDTH, DIAMOND_HEIGHT, direction, own, true), ...place }
        const width = cardWidth(own.length, direction)
        const height = cardHeight(node, own.length, direction)
        return { id: node.id, width, height, ports: layeredPorts(width, height, direction, own), ...place }
    })

    const taken = new Set<string>()
    const started = (id: string): boolean => ["done", "running", "wait", "error"].includes(statuses.get(id) ?? "todo")
    const derivedTaken = (edge: GraphEdge): boolean => edge.variant === undefined && hasRun && statuses.get(edge.source) === "done" && started(edge.target)
    for (const edge of usable) if (edge.variant === "taken" || derivedTaken(edge)) taken.add(edge.source)

    const counted = new Map<string, number>()
    const items: ResolvedEdge[] = []
    for (const edge of usable) {
        const base = edge.id ?? `${edge.source}->${edge.target}`
        const count = counted.get(base) ?? 0
        counted.set(base, count + 1)
        const id = count === 0 ? base : `${base}#${String(count)}`
        const source = byId.get(edge.source)
        const own = ports.get(edge.source) ?? []
        const asked = edge.sourcePort ?? (source !== undefined && isBranch(source) ? edge.label : undefined)
        const port = edge.variant === "back" || asked === undefined ? undefined : (own.find((candidate) => candidate.id === asked) ?? own.find((candidate) => candidate.label === asked))
        const sourceIsBranch = source !== undefined && (isBranch(source) || own.length > 1)
        const branchSkipped = edge.variant === "skipped" ? true : edge.variant === undefined && sourceIsBranch && taken.has(edge.source) && !derivedTaken(edge)
        const targetSkipped = edge.variant === undefined && statuses.get(edge.target) === "skipped"
        const variant = edge.variant ?? (branchSkipped || targetSkipped ? "skipped" : undefined)
        // A decision's branch is named at the start of its edge; a card's port names its own branch inside the card (in the spine layout, which draws no
        // port pill, on its edge too).
        const own_label = port === undefined ? edge.label : spine || (source !== undefined && (isDiamond(source) || source.container !== undefined)) ? (edge.label ?? port.label) : undefined
        // The layered layout keeps a note off the lines: words longer than a branch's name (a refusal's reason) belong to the step's status or drawer.
        const named = own_label === undefined || own_label === "" || (!spine && own_label.length > NOTE_CHARS) ? undefined : own_label
        const kind = edgeKindOf(edge, source, port, own, usable, shapes.get(edge.source) === "hexagon")
        // A branch that leaves a card's row says nothing on its line in the layered layout: the row names it, and the card dims the row the run did not take.
        const rowEdge = !spine && port !== undefined && own_label === undefined
        const words = [named, branchSkipped && !rowEdge ? skippedLabel : undefined].filter((part): part is string => part !== undefined && part !== "")
        // A loop's edge always says it loops: the mark before its words, or the mark alone.
        const style = edgeStyleOf(variant, statuses.get(edge.source), statuses.get(edge.target), hasRun)
        // The case of a switch the run took carries the check before its words.
        const mark: EdgeMark | undefined = kind === "loop" ? "loop" : (kind === "case" || kind === "default") && style === "taken" ? "check" : undefined
        const pill = words.length === 0 ? (mark === undefined ? undefined : "") : words.join(mark === undefined ? " \u00b7 " : " ")
        items.push({ id, edge, style, port, branchSkipped, kind, pill, mark, sourceIsCard: source?.container === undefined, targetIsCard: byId.get(edge.target)?.container === undefined, words: named, mayBeSkipped: sourceIsBranch && !rowEdge && skippedLabel !== undefined })
    }
    const resolved: ResolvedEdge[] = spine ? items : mergeParallel(items, skippedLabel)
    /** The words the layered layout reserves room for: the structure's own (the loop mark, the case check, the skipped words a branch may get), never the run's, so a run update never moves the graph. */
    const reserved = (item: ResolvedEdge): string | undefined => {
        const marked = item.kind === "loop" || item.kind === "case" || item.kind === "default"
        const words = [item.words, item.mayBeSkipped ? skippedLabel : undefined].filter((part): part is string => part !== undefined && part !== "")
        if (words.length === 0 && !marked) return undefined
        return marked ? `${MARK_ROOM}${words.join(" ")}` : words.join(" \u00b7 ")
    }
    const isBack = (item: ResolvedEdge): boolean => item.edge.variant === "back" || item.kind === "loop"
    const links = resolved.map((item) => {
        const label = spine ? (item.mark === undefined ? item.pill : `${MARK_ROOM}${item.pill ?? ""}`) : reserved(item)
        return {
            id: item.id,
            source: item.edge.source,
            target: item.edge.target,
            ...(item.port === undefined || (!spine && isBack(item)) ? (item.sourceIsCard ? { sourcePort: !spine && isBack(item) ? BACK_OUT_PORT : OUT_PORT } : {}) : { sourcePort: item.port.id }),
            ...(item.targetIsCard ? { targetPort: !spine && isBack(item) ? BACK_IN_PORT : IN_PORT } : {}),
            ...(label === undefined ? {} : { label, labelAt: spine ? ("TAIL" as const) : ("CENTER" as const) }),
            ...(item.edge.variant === "back" || item.kind === "loop" ? { back: true } : {}),
            kind: item.kind,
        }
    })
    return { statuses, shapes, ports, parents, sizes, links, edges: resolved }
}
