import { STEP_CARD } from "../stepCardSize.js"
import { estimateLabel, type Box, type FlowLayout, type LinkEnds, type Measure, type Route } from "../layout.js"
import type { GraphPosition } from "../types.js"
import { WIRE } from "../shared/wireSize.js"
import { JUMP_PREFIX, STEP_JUMP } from "./jumps.js"
import { STEP_BAR } from "./stepBarSize.js"
import { STEP_END } from "./stepShapeSize.js"

// The layout of a step graph: plain code with no browser in it, so a server lays the same graph out the same way.

/**
 * One step as the layout reads it. The layout chooses how wide it stands and asks its box at that width, so a card on a straight run is wide and the same card in
 * a branch narrow. `kind` says how its roads leave: an `if` from its two side vertices, a `bar` straight down from under it, an `end` nowhere, a `step` from its
 * bottom. A step that is a row says in its box whether its words stand under its tile (`isStacked`) and, asked with `isStacked`, gives the box where they do:
 * the steps of one row take one form.
 */
export interface StepNode {
    readonly id: string
    readonly kind?: "step" | "if" | "bar" | "end"
    readonly box: (width: number, isStacked?: boolean) => Box & { readonly isStacked?: boolean; readonly hasTag?: boolean; readonly oneLine?: number }
}

export interface StepsOptions<L extends LinkEnds> {
    /** The room across, in graph units, when it is less than a wide run needs (a phone: its width less its insets). Left out, a wide screen. */
    readonly across?: number
    /** Measures a road's words (default `estimateLabel`; a canvas in a page passes its own). */
    readonly measure?: Measure
    /** The width of a road back's pill (`stepJumpWidth` of its words); `STEP_JUMP.width` when left out. */
    readonly jumpWidth?: (link: L) => number
}

/** A road back laid out: the pill it ends in, the step it goes back to, and its wire into the pill. */
export interface JumpPlace<L extends LinkEnds = LinkEnds> extends Box {
    /** `jump:<link id>` (`JUMP_PREFIX`). */
    readonly id: string
    readonly targetId: string
    /** The road it stands for, as the app gave it. */
    readonly link: L
    readonly position: GraphPosition
    readonly points: Route["points"]
    /** The box of the road's words on its wire. */
    readonly label?: Route["label"]
}

/** A step graph laid out: its nodes and forward roads (`layout`), the links it drew as roads (`links`) and those that go back, each in its pill (`jumps`). */
export interface StepsLaid<L extends LinkEnds> {
    readonly layout: FlowLayout
    readonly links: readonly L[]
    readonly jumps: readonly JumpPlace<L>[]
    /** The steps whose words stand under their tile, for their own need or a step beside them: draw each with `isStacked`. */
    readonly stacked: ReadonlySet<string>
}

/** The rhythm of a step graph: between two steps, before a diamond, round a bar, on a road that carries words, and between a trunk and what hangs under it. */
const GAP = { step: 28, choice: 40, bar: 22, leaf: 36, words: 56, trunk: WIRE.trunk, drop: 30, dropWords: 62, column: 16, group: 48, lane: 20, track: 14, island: 48, tagged: 48 } as const

interface Point {
    readonly x: number
    readonly y: number
}
interface Rect {
    readonly l: number
    readonly t: number
    readonly r: number
    readonly b: number
}
/** A node where it stands; `isStacked` as its box said it. */
interface Stood extends Rect {
    readonly id: string
    readonly isStacked?: boolean
}
/** A road being drawn: the points it has so far, and the middle and the size of its words once they stand. */
interface Wire<L> {
    readonly road: Road<L>
    readonly points: readonly Point[]
    readonly words?: Rect
}
/** A link between two ids of the graph; a road back is one into its jump, and a virtual one leads into a part of the graph with several starts. */
interface Road<L> {
    readonly source: string
    readonly target: string
    readonly link: L | undefined
    readonly words: Box | undefined
}
/**
 * A part of the graph laid out round the axis of its first node (x 0) from its top (y 0): the nodes and wires it holds, what of it is taken (`solid`), and the
 * roads that leave it (`open`), each ending where the way straight down from its last point is free.
 */
interface Block<L> {
    readonly nodes: readonly Stood[]
    readonly wires: readonly Wire<L>[]
    readonly solid: readonly Rect[]
    readonly open: readonly Wire<L>[]
}

const movedRect = <R extends Rect>(rect: R, x: number, y: number): R => ({ ...rect, l: rect.l + x, r: rect.r + x, t: rect.t + y, b: rect.b + y })
const movedWire = <L>(wire: Wire<L>, x: number, y: number): Wire<L> => ({
    road: wire.road,
    points: wire.points.map((point) => ({ x: point.x + x, y: point.y + y })),
    ...(wire.words === undefined ? {} : { words: movedRect(wire.words, x, y) }),
})
const moved = <L>(block: Block<L>, x: number, y: number): Block<L> => ({
    nodes: block.nodes.map((node) => movedRect(node, x, y)),
    wires: block.wires.map((wire) => movedWire(wire, x, y)),
    solid: block.solid.map((rect) => movedRect(rect, x, y)),
    open: block.open.map((wire) => movedWire(wire, x, y)),
})
const footOf = <L>(wire: Wire<L>): Point => wire.points[wire.points.length - 1] ?? { x: 0, y: 0 }
/** The room a wire takes: each of its runs and its words. */
const roomOf = <L>(wire: Wire<L>): Rect[] => [
    ...wire.points.slice(1).map((to, index) => {
        const from = wire.points[index] ?? to
        return { l: Math.min(from.x, to.x) - 6, r: Math.max(from.x, to.x) + 6, t: Math.min(from.y, to.y), b: Math.max(from.y, to.y) }
    }),
    ...(wire.words === undefined ? [] : [wire.words]),
]
const solidOf = <L>(block: Block<L>): readonly Rect[] => [...block.solid, ...block.open.flatMap((wire) => roomOf(wire))]
const leftOf = <L>(block: Block<L>): number => -Math.min(0, ...solidOf(block).map((rect) => rect.l))
const rightOf = <L>(block: Block<L>): number => Math.max(0, ...solidOf(block).map((rect) => rect.r))
const bottomOf = <L>(block: Block<L>): number => Math.max(0, ...solidOf(block).map((rect) => rect.b))
/** Two blocks as one. */
const joined = <L>(a: Block<L>, b: Block<L>): Block<L> => ({ nodes: [...a.nodes, ...b.nodes], wires: [...a.wires, ...b.wires], solid: [...a.solid, ...b.solid], open: [...a.open, ...b.open] })
const withWires = <L>(block: Block<L>, wires: readonly Wire<L>[]): Block<L> => ({ ...block, wires: [...block.wires, ...wires], solid: [...block.solid, ...wires.flatMap((wire) => roomOf(wire))] })
const wordsAt = (words: Box | undefined, x: number, y: number): { readonly words?: Rect } =>
    words === undefined ? {} : { words: { l: x - words.width / 2, r: x + words.width / 2, t: y - words.height / 2, b: y + words.height / 2 } }

/** The graph as the walk reads it: its nodes, the roads out of each and into each, and the step every road into a node must pass (its nearest gate). */
interface Shape<L> {
    readonly nodes: ReadonlyMap<string, StepNode>
    readonly out: ReadonlyMap<string, readonly Road<L>[]>
    readonly into: ReadonlyMap<string, readonly Road<L>[]>
    /** The nodes where several roads meet, by the step all of them come from, in an order that puts each after what leads to it. */
    readonly meets: ReadonlyMap<string, readonly string[]>
    readonly across: number
    /** The steps that put their words under their tile because one beside them does. */
    readonly stacked: ReadonlySet<string>
}

const isWide = <L>(shape: Shape<L>): boolean => shape.across >= STEP_CARD.width
/** The width of one of `count` columns. */
const columnOf = <L>(shape: Shape<L>, count: number): number =>
    isWide(shape) ? (count === 2 ? STEP_CARD.branch : STEP_CARD.narrow) : Math.max(STEP_CARD.least, Math.min(STEP_CARD.branch, Math.floor((shape.across - GAP.column) / 2)))
/** The widest a step of the way that begins at `id` needs to say its words on one line each: the steps of its own run, up to where it forks again or meets another road. */
const wantedOf = <L>(shape: Shape<L>, id: string): number => {
    if ((shape.into.get(id) ?? []).length > 1) return 0
    const own = shape.nodes.get(id)?.box(STEP_CARD.width).oneLine ?? 0
    const [next, other] = shape.out.get(id) ?? []
    return next === undefined || other !== undefined ? own : Math.max(own, wantedOf(shape, next.target))
}
/** The width the columns of one fork share: their own, grown on a wide screen to what their words need, never past a step on the main road. */
const sharedColumnOf = <L>(shape: Shape<L>, roads: readonly Road<L>[]): number => {
    const column = columnOf(shape, roads.length)
    if (!isWide(shape) || roads.length < 2) return column
    return Math.min(STEP_CARD.width, Math.max(column, ...roads.map((road) => wantedOf(shape, road.target))))
}
const kindOf = <L>(shape: Shape<L>, id: string): NonNullable<StepNode["kind"]> => shape.nodes.get(id)?.kind ?? "step"
/** Whether a road is the only one into its target, so its target hangs under it. */
const isOwn = <L>(shape: Shape<L>, road: Road<L>): boolean => (shape.into.get(road.target) ?? []).length === 1
const isLeaf = <L>(shape: Shape<L>, road: Road<L>): boolean => isOwn(shape, road) && kindOf(shape, road.target) === "end"
/** The least road into a step that wears an edit tag: the road's insert button stands on its middle and the tag reaches up from the step's top edge, clear of each other. 0 with no tag. */
const tagRoom = <L>(shape: Shape<L>, id: string): number => (shape.nodes.get(id)?.box(STEP_CARD.width).hasTag === true ? GAP.tagged : 0)
const gapInto = <L>(shape: Shape<L>, road: Road<L>): number => {
    const kind = kindOf(shape, road.target)
    if (road.words !== undefined) return GAP.words
    return Math.max(kind === "if" ? GAP.choice : kind === "end" ? GAP.leaf : GAP.step, tagRoom(shape, road.target))
}

/** What a road leads to right under its source: its own part of the graph, or nothing yet when it goes on to a place several roads meet at. */
interface Way<L> {
    readonly road: Road<L>
    readonly block: Block<L> | undefined
    readonly left: number
    readonly right: number
}

const wayOf = <L>(shape: Shape<L>, road: Road<L>, width: number, depth: number): Way<L> => {
    const half = Math.max(road.words === undefined ? 0 : road.words.width / 2, 10)
    if (!isOwn(shape, road)) return { road, block: undefined, left: half, right: half }
    const block = layPart(shape, road.target, width, depth)
    return { road, block, left: Math.max(half, leftOf(block)), right: Math.max(half, rightOf(block)) }
}

/** A way standing at `x` with its top at `y`, reached by `points`: its part and the wire into it, or the road still open there. */
const stood = <L>(way: Way<L>, points: readonly Point[], words: { readonly words?: Rect }): Block<L> => {
    const wire: Wire<L> = { road: way.road, points, ...words }
    const end = footOf(wire)
    return way.block === undefined ? { nodes: [], wires: [], solid: [], open: [wire] } : withWires(moved(way.block, end.x, end.y), [wire])
}

/** Where a row of ways stands under its source: each way's `x`, the first and the last as far to either side, `least` apart at the least. */
const rowOf = <L>(ways: readonly Way<L>[], column: number, least: number): readonly number[] => {
    const isPlain = (way: Way<L>): boolean => way.left <= column / 2 + 1 && way.right <= column / 2 + 1
    const at: number[] = []
    ways.forEach((way, index) => {
        const before = ways[index - 1]
        const x = at[index - 1]
        at.push(before === undefined || x === undefined ? 0 : x + Math.max(least, before.right + way.left + (isPlain(before) && isPlain(way) ? GAP.column : GAP.group)))
    })
    const middle = ((at[0] ?? 0) + (at[at.length - 1] ?? 0)) / 2
    // Rounded outwards from the middle, so what stands evenly stays even.
    return at.map((x) => Math.sign(x - middle) * Math.round(Math.abs(x - middle)))
}

/** The one road on, and one that ends right there (an end, or a road back): the road on goes straight down, the other stands beside it. */
const layLeaf = <L>(shape: Shape<L>, own: Rect & { readonly id: string }, on: Road<L>, leaf: Road<L>, width: number, depth: number): Block<L> => {
    const half = own.r
    const height = own.b
    const isIf = kindOf(shape, own.id) === "if"
    const node = shape.nodes.get(leaf.target)
    const isJump = leaf.target.startsWith(JUMP_PREFIX)
    const ring = STEP_END.size / 2
    const words = leaf.words
    let beside: Block<L>
    if (isIf && isWide(shape) && node !== undefined) {
        // Level with the diamond's right vertex. An end whose road has words hangs just under it instead: its box is wider than its dot, and the words would lie in it.
        const box = node.box(STEP_CARD.width)
        const run = Math.max(40, (words?.width ?? 0) + 24)
        const left = isJump ? half + run : Math.max(half + 8, half + run + ring - box.width / 2)
        const isHung = !isJump && words !== undefined
        const top = isHung ? height / 2 + words.height / 2 + GAP.column / 2 : height / 2 - (isJump ? box.height / 2 : ring)
        const end = isJump ? left : left + box.width / 2 - (isHung ? 0 : ring)
        const rect = { id: leaf.target, l: left, r: left + box.width, t: top, b: top + box.height }
        const points = [{ x: half, y: height / 2 }, { x: end, y: height / 2 }, ...(isHung ? [{ x: end, y: top }] : [])]
        beside = withWires({ nodes: [rect], wires: [], solid: [rect], open: [] }, [{ road: leaf, points, ...wordsAt(words, (half + end - (isHung ? ring : 0)) / 2, height / 2) }])
    } else {
        // Hung under the source's right half, or under a diamond's right vertex, inside the room across.
        const room = isWide(shape) ? Number.POSITIVE_INFINITY : shape.across / 2
        const from = 16
        const x = isIf ? half + 18 : Math.min(from + STEP_CARD.least / 2, half - 20)
        const most = isJump ? Math.min(room, Math.max(half, x + 60)) - from : 2 * Math.min(x - from, room - x)
        const box = node?.box(Math.max(24, most)) ?? { width: 0, height: 0 }
        const boxWidth = Math.min(box.width, isJump ? Number.POSITIVE_INFINITY : Math.max(24, most))
        const left = isJump ? Math.max(from, Math.min(x - boxWidth / 2, room - boxWidth)) : x - boxWidth / 2
        const start = isIf ? height / 2 : height
        const top = isIf ? height + (words === undefined ? 12 : 34) : height + gapInto(shape, leaf)
        const rect = { id: leaf.target, l: left, r: left + boxWidth, t: top, b: top + box.height }
        const points = isIf ? [{ x: half, y: start }, { x, y: start }, { x, y: top }] : [{ x, y: start }, { x, y: top }]
        beside = withWires({ nodes: [rect], wires: [], solid: [rect], open: [] }, [{ road: leaf, points, ...wordsAt(words, x, isIf ? top - 22 : (start + top) / 2) }])
    }
    const gap = gapInto(shape, on)
    const isUnder = !(isIf && isWide(shape))
    const top = isUnder ? bottomOf(beside) + gap : Math.max(height + gap, bottomOf(beside) + GAP.column)
    return joined(beside, stood(wayOf(shape, on, width, depth), [{ x: 0, y: height }, { x: 0, y: top }], wordsAt(on.words, 0, top - gap / 2)))
}

/** The one road on, and one that goes past what it leads to (an if with nothing on its other side): the other runs down a lane beside it. */
const layPast = <L>(shape: Shape<L>, own: Rect & { readonly id: string }, on: Road<L>, past: Road<L>, width: number, depth: number): Block<L> => {
    const half = own.r
    const height = own.b
    const isIf = kindOf(shape, own.id) === "if"
    const way = wayOf(shape, on, isWide(shape) ? width : Math.min(width, shape.across - 2 * GAP.lane - 12), depth)
    const words = past.words
    const lane = Math.max(way.right + GAP.lane, half + (words === undefined ? GAP.lane : words.width + 28))
    const gap = isIf ? gapInto(shape, on) : Math.max(GAP.choice, gapInto(shape, on))
    const top = height + gap
    const main = stood(way, [{ x: 0, y: height }, { x: 0, y: top }], wordsAt(on.words, 0, height + (isIf ? gap / 2 : gap - 20)))
    const start = half - GAP.lane
    const run = isIf ? [{ x: half, y: height / 2 }, { x: lane, y: height / 2 }] : [{ x: start, y: height }, { x: start, y: height + GAP.trunk }, { x: lane, y: height + GAP.trunk }]
    const open: Wire<L> = { road: past, points: [...run, { x: lane, y: top }], ...wordsAt(words, isIf ? (half + lane - 12) / 2 : (start + lane) / 2, isIf ? height / 2 : height + GAP.trunk) }
    return { ...main, open: [...main.open, open] }
}

/** Every road out side by side, each over its own column: from under a bar straight down, from an if's two side vertices, or from one trunk and its bus. */
const layRow = <L>(shape: Shape<L>, own: Rect & { readonly id: string }, ways: readonly Way<L>[], column: number): Block<L> => {
    const half = own.r
    const height = own.b
    const kind = kindOf(shape, own.id)
    const hasWords = ways.some((way) => way.road.words !== undefined)
    const isSplit = kind === "if" && ways.length === 2 && isWide(shape)
    const least = isSplit ? 2 * (half + Math.max(...ways.map((way) => (way.road.words === undefined ? 24 : way.road.words.width + 28)))) : 0
    const at = rowOf(ways, column, least)
    const room = Math.max(0, ...ways.map((way) => tagRoom(shape, way.road.target)))
    const drop = kind === "bar" ? (hasWords ? GAP.words : GAP.bar) : isSplit ? 24 : GAP.trunk + (hasWords ? GAP.dropWords : GAP.drop)
    const top = height + Math.max(drop, room === 0 ? 0 : (kind === "bar" ? 0 : GAP.trunk) + room)
    return ways.reduce<Block<L>>(
        (block, way, index) => {
            const x = at[index] ?? 0
            const { words } = way.road
            if (isSplit) {
                const side = Math.sign(x)
                const run = Math.abs(x) - half
                // In the middle of the run, never further than 74 from the vertex unless long words would then reach back into the diamond's box.
                const out = Math.min((run - 12) / 2, Math.max(74, (words?.width ?? 0) / 2 + GAP.column / 2))
                return joined(block, stood(way, [{ x: side * half, y: height / 2 }, { x, y: height / 2 }, { x, y: top }], wordsAt(words, side * (half + out), height / 2)))
            }
            const points = kind === "bar" || x === 0 ? [{ x, y: height }, { x, y: top }] : [{ x: 0, y: height }, { x: 0, y: height + GAP.trunk }, { x, y: height + GAP.trunk }, { x, y: top }]
            return joined(block, stood(way, points, wordsAt(words, x, kind === "bar" ? (height + top) / 2 : height + GAP.trunk + 27)))
        },
        { nodes: [], wires: [], solid: [], open: [] },
    )
}

/** How far a row of ways reaches to its farther side. */
const sideOf = <L>(ways: readonly Way<L>[], at: readonly number[]): number => Math.max(0, ...ways.map((way, index) => Math.max(way.left - (at[index] ?? 0), way.right + (at[index] ?? 0))))

/** Whether the ways out of a step are more than the room across holds side by side, so they stand under each other. */
const isStack = <L>(shape: Shape<L>, ways: readonly Way<L>[], column: number): boolean => !isWide(shape) && ways.length > 1 && 2 * sideOf(ways, rowOf(ways, column, 0)) > shape.across + 1

/** The room a stack leaves on either side of its ways: the rail that leads to each at the left, the roads that go on past the others at the right. */
const inStack = <L>(shape: Shape<L>): Shape<L> => ({ ...shape, across: Math.max(2 * STEP_CARD.least + GAP.column, shape.across - 2 * GAP.lane) })

/**
 * The ways out under each other, on a phone: the first straight down, the others from a rail at the left edge, each with its words over its own step. A road that
 * goes on past them runs down the right edge to the foot of the stack.
 */
const layStack = <L>(shape: Shape<L>, own: Rect & { readonly id: string }, ways: readonly Way<L>[]): Block<L> => {
    const height = own.b
    const isIf = kindOf(shape, own.id) === "if"
    const inner = inStack(shape).across / 2
    const rail = -inner - GAP.lane + 6
    const lanes: string[] = []
    let foot = height
    const stack = ways.reduce<Block<L>>(
        (block, way, index) => {
            const { words } = way.road
            const drop = words === undefined ? GAP.lane : GAP.words - GAP.column
            const bend = index === 0 ? height + (isIf ? 0 : GAP.trunk) : foot + GAP.group / 2
            const top = bend + drop + (index === 0 ? GAP.column : 0)
            const start = isIf ? [{ x: own.l, y: height / 2 }] : [{ x: 0, y: height }, { x: 0, y: height + GAP.trunk }]
            const points = index === 0 ? [{ x: 0, y: height }, { x: 0, y: top }] : [...start, { x: rail, y: start[start.length - 1]?.y ?? 0 }, { x: rail, y: bend }, { x: 0, y: bend }, { x: 0, y: top }]
            const part = stood(way, points, wordsAt(words, 0, (bend + top) / 2 + 2))
            foot = Math.max(top, bottomOf(part))
            if (index === ways.length - 1) return joined(block, part)
            const open = part.open.map((wire): Wire<L> => {
                if (!lanes.includes(wire.road.target)) lanes.push(wire.road.target)
                const lane = inner + GAP.lane - 6 + lanes.indexOf(wire.road.target) * GAP.track
                const end = footOf(wire)
                return { ...wire, points: [...wire.points.slice(0, -1), { x: end.x, y: foot + 8 }, { x: lane, y: foot + 8 }, { x: lane, y: foot + 8 }] }
            })
            return joined(block, { ...part, open })
        },
        { nodes: [], wires: [], solid: [], open: [] },
    )
    const isLane = (wire: Wire<L>): boolean => footOf(wire).x >= inner
    return { ...stack, open: stack.open.map((wire) => (isLane(wire) ? { ...wire, points: [...wire.points.slice(0, -1), { x: footOf(wire).x, y: foot }] } : wire)) }
}

/**
 * Where the open roads into `id` meet: under everything they pass, on the axis when one of them runs down it (always on a phone), else in the middle of them. A road that goes
 * further on and would run into it is led round its nearer side first.
 */
const meet = <L>(shape: Shape<L>, block: Block<L>, id: string, width: number, depth: number): Block<L> => {
    const ours = block.open.filter((wire) => wire.road.target === id)
    if (ours.length === 0) return block
    const isBar = kindOf(shape, id) === "bar"
    const xs = ours.map((wire) => footOf(wire).x)
    // On a phone the roads of a stack come down its edge: what they lead to stands on the axis again, not under the edge.
    const axis = !isWide(shape) || xs.some((x) => Math.abs(x) < 1) ? 0 : Math.round((Math.min(...xs) + Math.max(...xs)) / 2)
    const span = 2 * Math.max(...xs.map((x) => Math.abs(x - axis)))
    const part = layPart(shape, id, width, depth, Math.max(span, Math.min(shape.across, span + 2 * STEP_BAR.inset)))
    const [left, right] = [axis - leftOf(part), axis + rightOf(part)]
    const tracks = { count: 0, left: 0, right: 0 }
    const others = block.open.flatMap((wire) => {
        if (ours.includes(wire)) return []
        const { x } = footOf(wire)
        if (x < left - 10 || x > right + 10) return [{ wire, lane: x, track: 0 }]
        const side = x < axis ? "left" : "right"
        const lane = side === "left" ? left - GAP.lane - tracks.left * GAP.track : right + GAP.lane + tracks.right * GAP.track
        tracks[side] += 1
        tracks.count += 1
        return [{ wire, lane, track: tracks.count }]
    })
    const lanes = others.filter((other) => other.track > 0).map((other) => other.lane)
    const [from, to] = [Math.min(left, ...xs, ...lanes) - 8, Math.max(right, ...xs, ...lanes) + 8]
    const base = Math.max(...block.solid.filter((rect) => rect.l < to && rect.r > from).map((rect) => rect.b), ...block.open.map((wire) => footOf(wire).y))
    const under = base + tracks.count * GAP.track
    const bus = under + GAP.column
    const top = isBar ? under + GAP.step : Math.max(bus + 24, under + tagRoom(shape, id))
    const wires = ours.map((wire): Wire<L> => {
        const { x } = footOf(wire)
        const last = isBar || Math.abs(x - axis) < 1 ? [{ x, y: top }] : [{ x, y: bus }, { x: axis, y: bus }, { x: axis, y: top }]
        return { ...wire, points: [...wire.points.slice(0, -1), ...last] }
    })
    const open = others.map(({ wire, lane, track }): Wire<L> => {
        if (track === 0) return wire
        const y = base + track * GAP.track
        return { ...wire, points: [...wire.points.slice(0, -1), { x: footOf(wire).x, y }, { x: lane, y }, { x: lane, y: top }] }
    })
    return joined(withWires({ ...block, open }, wires), moved(part, axis, top))
}

/** The part of the graph that begins at `id`: the node at its top, its roads out under it, and every place where roads out of it meet again. */
const layPart = <L>(shape: Shape<L>, id: string, width: number, depth: number, span = 0): Block<L> => {
    const node = shape.nodes.get(id)
    const roads = shape.out.get(id) ?? []
    const isBar = kindOf(shape, id) === "bar"
    const column = sharedColumnOf(shape, roads)
    const [first, second] = roads
    const isAlone = roads.length === 1 && first !== undefined
    const isRow = !isAlone && roads.length > 0
    // A bar is as wide as what it stands over, so its branches are laid out before it.
    const waysIn = (room: Shape<L>, across: number): readonly Way<L>[] => roads.map((road) => wayOf(room, road, across, depth + 1))
    const ways = isBar && isRow ? waysIn(shape, column) : []
    const reach = isBar && isRow ? Math.min(shape.across, 2 * Math.max(...rowOf(ways, column, 0).map(Math.abs)) + 2 * STEP_BAR.inset) : 0
    const box = node?.box(isBar ? Math.max(span, reach, 2 * STEP_BAR.inset) : width, shape.stacked.has(id)) ?? { width: 0, height: 0 }
    const own: Stood = { id, l: -box.width / 2, r: box.width / 2, t: 0, b: box.height, ...(box.isStacked === undefined ? {} : { isStacked: box.isStacked }) }
    const top: Block<L> = { nodes: node === undefined ? [] : [own], wires: [], solid: [own], open: [] }
    const under = (): Block<L> => {
        if (first === undefined) return { nodes: [], wires: [], solid: [], open: [] }
        if (isAlone) {
            // Under a join its words stand beside the road, clear of the state on the next step's top edge.
            const y = box.height + (isBar && first.words === undefined ? Math.max(GAP.choice, gapInto(shape, first)) : gapInto(shape, first))
            return stood(wayOf(shape, first, width, depth), [{ x: 0, y: box.height }, { x: 0, y }], wordsAt(first.words, 0, (box.height + y) / 2))
        }
        if (!isBar && node !== undefined && roads.length === 2 && second !== undefined) {
            if (isLeaf(shape, first) !== isLeaf(shape, second)) return isLeaf(shape, second) ? layLeaf(shape, own, first, second, width, depth) : layLeaf(shape, own, second, first, width, depth)
            if (isOwn(shape, first) !== isOwn(shape, second)) return isOwn(shape, first) ? layPast(shape, own, first, second, width, depth) : layPast(shape, own, second, first, width, depth)
        }
        const beside = isBar ? ways : waysIn(shape, column)
        const room = inStack(shape)
        return isStack(shape, beside, column) ? layStack(shape, own, waysIn(room, Math.min(width, room.across))) : layRow(shape, own, beside, column)
    }
    const run = depth === 0 ? width : Math.max(width, Math.min(STEP_CARD.joined, shape.across))
    return (shape.meets.get(id) ?? []).reduce((block, at) => meet(shape, block, at, run, depth), joined(top, under()))
}

/** The links that go back to an earlier step: each closes a cycle and its target is declared no later than its source. */
const backsOf = <L extends LinkEnds>(ids: readonly string[], links: readonly L[]): ReadonlySet<L> => {
    const next = new Map<string, string[]>()
    for (const link of links) next.set(link.source, [...(next.get(link.source) ?? []), link.target])
    const place = new Map(ids.map((id, index) => [id, index] as const))
    const reach = new Map<string, ReadonlySet<string>>()
    const reachOf = (from: string): ReadonlySet<string> => {
        const known = reach.get(from)
        if (known !== undefined) return known
        const seen = new Set<string>([from])
        const stack = [from]
        for (let at = stack.pop(); at !== undefined; at = stack.pop()) for (const to of next.get(at) ?? []) if (!seen.has(to)) { seen.add(to); stack.push(to) }
        reach.set(from, seen)
        return seen
    }
    return new Set(links.filter((link) => link.back === true || ((place.get(link.target) ?? 0) <= (place.get(link.source) ?? 0) && reachOf(link.target).has(link.source))))
}

/** The nodes so that each stands after every node that leads to it, those given first staying first. */
const inOrder = <L>(ids: readonly string[], into: ReadonlyMap<string, readonly Road<L>[]>): readonly string[] => {
    const done = new Set<string>()
    const order: string[] = []
    const visit = (id: string): void => {
        if (done.has(id)) return
        done.add(id)
        for (const road of into.get(id) ?? []) visit(road.source)
        order.push(id)
    }
    ids.forEach(visit)
    return order
}

/** Where roads meet again: for each node several roads lead to, the last step every one of them passed. */
const meetsOf = <L>(order: readonly string[], into: ReadonlyMap<string, readonly Road<L>[]>): ReadonlyMap<string, readonly string[]> => {
    const gate = new Map<string, string | undefined>()
    const deep = new Map<string, number>()
    const meets = new Map<string, string[]>()
    for (const id of order) {
        const roads = into.get(id) ?? []
        const common = roads.map((road) => road.source).reduce<string | undefined>((a, b) => {
            let [one, two]: [string | undefined, string | undefined] = [a, b]
            while (one !== undefined && two !== undefined && one !== two) {
                if ((deep.get(one) ?? 0) >= (deep.get(two) ?? 0)) one = gate.get(one)
                else two = gate.get(two)
            }
            return one
        }, roads[0]?.source)
        gate.set(id, common)
        deep.set(id, common === undefined ? 0 : (deep.get(common) ?? 0) + 1)
        if (roads.length > 1 && common !== undefined) meets.set(common, [...(meets.get(common) ?? []), id])
    }
    return meets
}

/** The steps whose words stand beside their tile while a step beside them has them under it (the two overlap over more than half the lower one's height). */
const unevenOf = <L>(blocks: readonly Block<L>[]): readonly string[] => {
    const rows = blocks.flatMap((block) => block.nodes).filter((node) => node.isStacked !== undefined)
    const isBeside = (a: Stood, b: Stood): boolean => 2 * (Math.min(a.b, b.b) - Math.max(a.t, b.t)) > Math.min(a.b - a.t, b.b - b.t)
    return rows.filter((node) => node.isStacked === false && rows.some((other) => other.isStacked === true && isBeside(node, other))).map((node) => node.id)
}

/** The id of the unseen step over a part of the graph with several starts. */
const START = "start:"

/**
 * THE LAYOUT OF A STEP GRAPH, top to bottom, the same for the same graph wherever it runs. A straight run is one column of wide cards; an if opens to its two
 * sides; three cases or branches stand side by side in narrow cards; roads that meet again meet in the middle under them; a road that ends right there stands
 * beside the one that goes on. A road back (`back`, or one that closes a cycle to a step given earlier) ends in a jump at the foot of its column. Each part keeps
 * its own room, so nothing stands on anything else. With `across` (a phone) a run takes that width, two branches
 * share it, and branches it has no room for side by side stand under each other.
 */
export const layoutSteps = <L extends LinkEnds>(nodes: readonly StepNode[], links: readonly L[], options: StepsOptions<L> = {}): StepsLaid<L> => {
    const { across = Number.POSITIVE_INFINITY, measure = estimateLabel, jumpWidth } = options
    const given = new Set(nodes.map((node) => node.id))
    const usable = links.filter((link) => given.has(link.source) && given.has(link.target))
    const backs = backsOf(nodes.map((node) => node.id), usable)
    const idOf = (link: L): string => link.id ?? `e${String(links.indexOf(link))}`
    const wordsOf = (link: L): Box | undefined => (link.label === undefined || link.label === "" ? undefined : measure(link.label))
    const roads = usable.map((link): Road<L> => ({ source: link.source, target: backs.has(link) ? `${JUMP_PREFIX}${idOf(link)}` : link.target, link, words: wordsOf(link) }))
    const jumps = usable.filter((link) => backs.has(link)).map((link) => ({ link, id: `${JUMP_PREFIX}${idOf(link)}` }))
    const all: readonly StepNode[] = [...nodes, ...jumps.map(({ link, id }): StepNode => ({ id, kind: "end", box: (width) => ({ width: Math.min(width, jumpWidth?.(link) ?? STEP_JUMP.width), height: STEP_JUMP.height }) }))]

    // The parts that no road joins stand under each other, each under one step (an unseen one where it has several starts).
    const group = new Map(all.map((node) => [node.id, node.id] as const))
    const groupOf = (id: string): string => {
        let at = id
        for (let up = group.get(at); up !== undefined && up !== at; up = group.get(at)) at = up
        return at
    }
    for (const road of roads) group.set(groupOf(road.target), groupOf(road.source))
    const hasInto = new Set(roads.map((road) => road.target))
    const starts = new Map<string, string[]>()
    for (const { id } of all) if (!hasInto.has(id)) starts.set(groupOf(id), [...(starts.get(groupOf(id)) ?? []), id])
    const tops = [...starts].map(([key, ids]) => ({ id: ids.length === 1 && ids[0] !== undefined ? ids[0] : `${START}${key}`, ids }))
    const led = tops.flatMap(({ id, ids }) => (ids.length === 1 ? [] : ids.map((target): Road<L> => ({ source: id, target, link: undefined, words: undefined }))))
    const out = new Map<string, Road<L>[]>()
    const into = new Map<string, Road<L>[]>()
    for (const road of [...led, ...roads]) {
        out.set(road.source, [...(out.get(road.source) ?? []), road])
        into.set(road.target, [...(into.get(road.target) ?? []), road])
    }
    const order = inOrder([...tops.map((top) => top.id), ...all.map((node) => node.id)], into)
    const meets = meetsOf(order, into)
    const shapeOf = (stacked: ReadonlySet<string>): Shape<L> => ({ nodes: new Map(all.map((node) => [node.id, node] as const)), out, into, meets, across, stacked })
    const run = Math.min(STEP_CARD.width, across)

    const laidWith = (stacked: ReadonlySet<string>): readonly Block<L>[] => {
        const shape = shapeOf(stacked)
        let foot = 0
        return tops.map((top) => {
            const block = moved(layPart(shape, top.id, run, 0), 0, foot)
            foot = bottomOf(block) + GAP.island
            return block
        })
    }
    // The steps of one row take one form: as soon as one puts its words under its tile, those beside it do. A round that adds no step is the last.
    let held: ReadonlySet<string> = new Set<string>()
    let placed = laidWith(held)
    for (let more = unevenOf(placed).filter((id) => !held.has(id)); more.length > 0; more = unevenOf(placed).filter((id) => !held.has(id))) {
        held = new Set([...held, ...more])
        placed = laidWith(held)
    }
    const left = Math.max(0, ...placed.map((block) => leftOf(block)))
    const whole = placed.map((block) => moved(block, left, 0))
    const boxes = new Map(whole.flatMap((block) => block.nodes).map((node) => [node.id, node] as const))
    const routes = new Map<L, Route>()
    for (const wire of whole.flatMap((block) => [...block.wires, ...block.open])) {
        if (wire.road.link === undefined) continue
        const points = wire.points.map((point) => [Math.round(point.x), Math.round(point.y)] as const)
        routes.set(wire.road.link, { points: straight(points), ...(wire.words === undefined ? {} : { label: { x: Math.round(wire.words.l), y: Math.round(wire.words.t), width: Math.round(wire.words.r - wire.words.l), height: Math.round(wire.words.b - wire.words.t) } }) })
    }
    const corner = (id: string): GraphPosition => ({ x: Math.round(boxes.get(id)?.l ?? 0), y: Math.round(boxes.get(id)?.t ?? 0) })
    const sizeOf = (id: string): Box => ({ width: Math.round((boxes.get(id)?.r ?? 0) - (boxes.get(id)?.l ?? 0)), height: Math.round((boxes.get(id)?.b ?? 0) - (boxes.get(id)?.t ?? 0)) })
    const forward = usable.filter((link) => !backs.has(link))
    return {
        layout: {
            positions: Object.fromEntries(nodes.map((node) => [node.id, corner(node.id)])),
            boxes: Object.fromEntries(nodes.map((node) => [node.id, sizeOf(node.id)])),
            routes: Object.fromEntries(forward.flatMap((link) => { const route = routes.get(link); return route === undefined ? [] : [[idOf(link), route] as const] })),
            ports: {},
        },
        links: forward,
        jumps: jumps.map(({ link, id }): JumpPlace<L> => {
            const route = routes.get(link)
            return { id, targetId: link.target, link, position: corner(id), ...sizeOf(id), points: route?.points ?? [], ...(route?.label === undefined ? {} : { label: route.label }) }
        }),
        stacked: new Set([...boxes.values()].flatMap((node) => (node.isStacked === true ? [node.id] : []))),
    }
}

/** The points of a road without those that turn nothing. */
const straight = (points: Route["points"]): Route["points"] =>
    points.filter((point, index) => {
        const before = points[index - 1]
        const after = points[index + 1]
        if (before === undefined) return true
        if (before[0] === point[0] && before[1] === point[1]) return false
        return after === undefined || !((before[0] === point[0] && point[0] === after[0]) || (before[1] === point[1] && point[1] === after[1]))
    })
