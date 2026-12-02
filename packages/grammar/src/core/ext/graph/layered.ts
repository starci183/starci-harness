import ElkModule from "elkjs/lib/elk.bundled.js"
import type { ELK, ElkExtendedEdge, ElkNode, ElkPort, LayoutOptions } from "elkjs/lib/elk-api.js"
import { estimateLabel, isAncestor, layoutElk, portKey, treeOf, usableLinks, type Box, type FlowLayout, type LayoutPort, type LayoutSettings, type LinkEnds, type PortSide, type Route, type SizedNode, type Tree } from "./layout.js"
import type { GraphDirection, GraphPosition } from "./types.js"

/**
 * THE LAYERED LAYOUT of a `FlowGraph` (`layout="layered"`, owner 2026-11-27: "nothing overlaps"). ELK `layered` places every node AND routes every
 * edge (one run, or two when an end is shared, rule 2); nothing is moved or re-routed by hand afterwards, so ELK's guarantees hold on the drawing:
 *
 * 1. **Ports in row order.** Each output port of a node (a branch row of an if, a switch, a loop or a parallel step) is its own ELK port on the end side
 *    (east, left to right), in the order of its rows: `FIXED_POS` where the card says where its row's handle stands (measured, see `GraphCanvas`), else
 *    `FIXED_ORDER`. An edge into a card enters by its entry port on the start side.
 * 2. **Orthogonal routes on their own tracks** (owner 2026-12-01: "every edge visible"). Every edge is orthogonal, never merged with another
 *    (`mergeEdges` and `mergeHierarchyEdges` off): each runs its own track, `edgeEdge` from a parallel edge and `edgeNode` from a node, and never through
 *    one. ELK widens a layer gap until every track of it fits. A port two or more edges share an end at (three ways converging on one step, a start that
 *    leads two places) is split into one port per edge along its side (`sharedEnds`, `fanOffsets`), so they stand side by side to the border and never
 *    ride one segment. Each step's first way forward has ELK's straightness priority, so a long edge never bends the main road.
 * 3. **Labels placed, never on a line.** An edge's words are an ELK centre label, a real box (`measure`): ELK gives it its own room in the layer gap on
 *    its own edge, so the router keeps every line and node off it. An edge out of a port carries no words (the row names the branch; see `resolveFlow`).
 * 4. **Back edges round the outside.** A loop's body returning to its head, a wait's retry: ELK breaks the cycle at the edge (it is given last, flagged
 *    `back`) and routes it round the nodes in a lane of its own (`feedbackEdges`); the graph draws it dashed.
 * 5. **A step graph is roomy and straight** (`density: "steps"`, the owner's canvas): `LAYERED_STEP_SPACING`, wider still than `LAYERED_SPACING` so every
 *    wire of a converging or long edge shows; the main road stays on one straight row.
 * 6. **Deterministic.** The same nodes, sizes, ports and edges give the same layout (a fixed seed, the model order kept); the canvas runs it again only when
 *    that structure changes, never on a run update.
 */

/**
 * The room between two nodes of one layer, between two layers, between an edge and a node, between two parallel edges, round a label, between two
 * separate parts of the graph, and between two ports of one side (owner 2026-12-01: generous, so every edge is visible). The layer gap is a floor: ELK
 * widens it until every edge track of the gap fits `edgeEdge` apart.
 */
export const LAYERED_SPACING = { nodeNode: 56, betweenLayers: 96, edgeNode: 28, edgeEdge: 16, label: 8, components: 72, portPort: 12 } as const

/**
 * The room of a workflow step graph (`density: "steps"`, NIVO's canvas). The owner's rule of 2026-12-01 overrides the compact canvas of 2026-11-27 (a
 * column every 218px, 5px between tracks), where converging wires ran on top of each other: 80px between two columns of cards (a 196px card, so a column
 * every 276px at the least; 112 opened a 15-step flow 6000px wide, owner 2026-12-01: "keep edges visible but not so far"), 64px between two cards of one
 * column, 28px between a wire and a card and 20px between two parallel wires, so three wires converging on one step, a long wire over a layer and a loop's
 * return each keep a track of their own (ELK widens a gap until its tracks fit).
 */
export const LAYERED_STEP_SPACING = { nodeNode: 64, betweenLayers: 80, edgeNode: 28, edgeEdge: 20, label: 8, components: 80, portPort: 12 } as const

type Spacing = { readonly [K in keyof typeof LAYERED_SPACING]: number }

const ELK_DIRECTION: Readonly<Record<GraphDirection, string>> = { LR: "RIGHT", TB: "DOWN" }

const options = (direction: GraphDirection, density: "roomy" | "steps" = "roomy", cycles: "MODEL_ORDER" | "DEPTH_FIRST" = "DEPTH_FIRST"): LayoutOptions => {
    const spacing: Spacing = density === "steps" ? LAYERED_STEP_SPACING : LAYERED_SPACING
    return {
    "elk.algorithm": "layered",
    "elk.direction": ELK_DIRECTION[direction],
    "elk.edgeRouting": "ORTHOGONAL",
    "elk.randomSeed": "1",
    "elk.spacing.nodeNode": String(spacing.nodeNode),
    "elk.layered.spacing.nodeNodeBetweenLayers": String(spacing.betweenLayers),
    "elk.spacing.edgeNode": String(spacing.edgeNode),
    "elk.layered.spacing.edgeNodeBetweenLayers": String(spacing.edgeNode),
    "elk.spacing.edgeEdge": String(spacing.edgeEdge),
    "elk.layered.spacing.edgeEdgeBetweenLayers": String(spacing.edgeEdge),
    "elk.spacing.edgeLabel": String(spacing.label),
    "elk.spacing.labelNode": String(spacing.label),
    "elk.spacing.portPort": String(spacing.portPort),
    // A step graph's words sit ON their line: an inline centre label, a real box ELK keeps every other line and node off (owner 2026-12-02, final).
    "elk.edgeLabels.inline": density === "steps" ? "true" : "false",
    "elk.layered.edgeLabels.sideSelection": "ALWAYS_UP",
    // The model order (the app's order of nodes and edges) settles every tie, so the same graph always comes out the same.
    "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
    // `cycles`: DEPTH_FIRST turns an edge only on a cycle; MODEL_ORDER turns every edge into a step declared before its source, which `layoutSteps` runs
    // first to read the author's roads back off the layout (never an accident of a depth-first walk).
    "elk.layered.cycleBreaking.strategy": cycles,
    "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
    // A step graph keeps its main road on one straight row: Brandes-Koepf aligned to the top-left run (LEFTDOWN) puts the chain of first ways on one line,
    // every wire of it straight, and stacks a branch's other ways below it; balanced would average the merges back into the road and let the row drift.
    // Any other graph keeps network simplex.
    ...(density === "steps"
        ? { "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF", "elk.layered.nodePlacement.bk.fixedAlignment": "LEFTDOWN" }
        : { "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX" }),
    "elk.layered.nodePlacement.favorStraightEdges": "true",
    // A back edge runs round the nodes in a lane of its own, never through a column.
    "elk.layered.feedbackEdges": "true",
    // A step graph: every edge into a step meets ONE in-port, merged into one trunk that enters the top-mid with one arrow (owner 2026-12-02, final).
    // Any other graph: no two edges share a segment, never one port's trunk (the owner's "every edge visible", 2026-12-01).
    "elk.layered.mergeEdges": density === "steps" ? "true" : "false",
    "elk.layered.mergeHierarchyEdges": "false",
    "elk.separateConnectedComponents": "true",
    "elk.spacing.componentComponent": String(spacing.components),
    "elk.json.edgeCoords": "ROOT",
    "elk.padding": "[top=0,left=0,bottom=0,right=0]",
    }
}

/** elkjs is a CommonJS bundle that sets `default` on its constructor; under Node the import is that constructor's module object, under a bundler the constructor itself. */
const Elk: typeof ElkModule = (ElkModule as unknown as { readonly default?: typeof ElkModule }).default ?? ElkModule
let engine: ELK | undefined

/** ELK reads a side's ports clockwise: down the east side, right to left along the south one. */
const REVERSED: ReadonlySet<PortSide> = new Set<PortSide>(["SOUTH", "WEST"])

const elkPorts = (node: SizedNode): ElkPort[] | undefined => {
    const ports = node.ports
    if (ports === undefined || ports.length === 0) return undefined
    return ports.map((port) => {
        const same = ports.filter((other) => other.side === port.side)
        const at = same.indexOf(port)
        return {
            id: portKey(node.id, port.id),
            width: 0,
            height: 0,
            ...(port.at === undefined ? {} : { x: port.at.x, y: port.at.y }),
            layoutOptions: { "elk.port.side": port.side, "elk.port.index": String(REVERSED.has(port.side) ? same.length - 1 - at : at) },
        }
    })
}

const elkNode = (tree: Tree, id: string, direction: GraphDirection, density: "roomy" | "steps", cycles: "MODEL_ORDER" | "DEPTH_FIRST"): ElkNode => {
    const node = tree.byId.get(id)
    if (node === undefined) return { id }
    const kids = tree.kids.get(id) ?? []
    const ports = elkPorts(node)
    const isContainer = kids.length > 0
    const constraint = node.ports === undefined || node.ports.length === 0 ? {} : { "elk.portConstraints": node.ports.every((port) => port.at !== undefined) ? "FIXED_POS" : "FIXED_ORDER" }
    const insets = node.insets
    const aside = isContainer ? undefined : node.aside
    return {
        id,
        ...(isContainer ? {} : { width: node.width, height: node.height }),
        ...(ports === undefined ? {} : { ports }),
        // The aside is an outside node label right of the node, centred on its height (ELK drops a label with no text, so it holds a space): ELK keeps its room in the node's margin, so the node and its
        // ports stay where they are (the main road stays straight) and only the layer's other nodes move aside.
        ...(aside === undefined ? {} : { labels: [{ id: `${id}${ASIDE}`, text: " ", width: aside.width, height: aside.height }] }),
        ...(isContainer ? { children: kids.map((kid) => elkNode(tree, kid, direction, density, cycles)) } : {}),
        layoutOptions: {
            ...constraint,
            ...(aside === undefined ? {} : { "elk.nodeLabels.placement": aside.side === "WEST" ? "OUTSIDE V_CENTER H_LEFT" : "OUTSIDE V_CENTER H_RIGHT" }),
            ...(isContainer
                ? {
                      ...options(direction, density, cycles),
                      "elk.padding": `[top=${String(insets?.top ?? 16)},left=${String(insets?.left ?? 16)},bottom=${String(insets?.bottom ?? 16)},right=${String(insets?.right ?? 16)}]`,
                      "elk.nodeSize.constraints": "MINIMUM_SIZE",
                      "elk.nodeSize.minimum": `(${String(node.width)},${String(node.height)})`,
                  }
                : {}),
        },
    }
}

/** The id suffix of a node's aside label. */
const ASIDE = "::aside"

interface Collected {
    readonly positions: Record<string, GraphPosition>
    readonly boxes: Record<string, Box>
    readonly ports: Record<string, GraphPosition>
    readonly edges: ElkExtendedEdge[]
    /** Each aside where ELK put it, in the frame of its node. */
    readonly asides: Record<string, GraphPosition & Box>
}

/** The nodes, the ports and the edges of the laid-out graph, at every depth (ELK keeps an edge in the node that holds both its ends). */
const collect = (parent: ElkNode, into: Collected): void => {
    for (const edge of parent.edges ?? []) into.edges.push(edge)
    for (const child of parent.children ?? []) {
        into.positions[child.id] = { x: Math.round(child.x ?? 0), y: Math.round(child.y ?? 0) }
        into.boxes[child.id] = { width: Math.round(child.width ?? 0), height: Math.round(child.height ?? 0) }
        for (const port of child.ports ?? []) into.ports[port.id] = { x: Math.round(port.x ?? 0), y: Math.round(port.y ?? 0) }
        const aside = child.labels?.find((label) => label.id === `${child.id}${ASIDE}`)
        if (aside !== undefined) into.asides[child.id] = { x: Math.round(aside.x ?? 0), y: Math.round(aside.y ?? 0), width: Math.round(aside.width ?? 0), height: Math.round(aside.height ?? 0) }
        collect(child, into)
    }
}

const hasPort = (tree: Tree, node: string, port: string): boolean => tree.byId.get(node)?.ports?.some((candidate) => candidate.id === port) ?? false

type Point = readonly [number, number]

/** A route's points with every repeated point and every point in the middle of a straight run dropped. */
const tidy = (points: readonly Point[]): Point[] => {
    const out: Point[] = []
    for (const point of points) {
        const last = out[out.length - 1]
        if (last !== undefined && last[0] === point[0] && last[1] === point[1]) continue
        const before = out[out.length - 2]
        if (before !== undefined && last !== undefined && ((before[0] === last[0] && last[0] === point[0]) || (before[1] === last[1] && last[1] === point[1]))) out[out.length - 1] = point
        else out.push(point)
    }
    return out
}

/** The mark of a port split off a shared end: `<port id>::fan::<edge id>`, one per edge at that end. */
const FAN = "::fan::"

/** One edge at a shared end: its id and whether the end is its source or its target. */
interface FanEdge {
    readonly id: string
    readonly side: "source" | "target"
}

/** A port (with a place of its own, `at`) that two or more edges start or end at, and the edges there, in the model's order. */
interface SharedEnd {
    readonly node: SizedNode
    readonly port: LayoutPort & { readonly at: { readonly x: number; readonly y: number } }
    readonly edges: readonly FanEdge[]
}

/** The least room between two split ports of one side before they spread over the whole side instead. */
const MIN_FAN = 8

/** The key of one edge at one shared end: where its own port's offset is kept. */
const fanKey = (node: string, port: string, edge: string): string => `${node}\u0000${port}\u0000${edge}`

/** The axis a port's side runs along: a left or right side runs down (y), a top or bottom side across (x). */
const alongY = (side: PortSide): boolean => side === "WEST" || side === "EAST"

/** The link of the graph with the id its route is returned under. */
interface Named {
    readonly id: string
    readonly link: LinkEnds
}

/** Every port two or more edges share an end at. A port the layout places itself (no `at`) is left as it is. */
const sharedEnds = (tree: Tree, named: readonly Named[]): readonly SharedEnd[] => {
    const found = new Map<string, { node: SizedNode; port: SharedEnd["port"]; edges: FanEdge[] }>()
    for (const { id, link } of named)
        for (const side of ["source", "target"] as const) {
            const node = tree.byId.get(side === "source" ? link.source : link.target)
            const portId = side === "source" ? link.sourcePort : link.targetPort
            const port = portId === undefined ? undefined : node?.ports?.find((candidate) => candidate.id === portId)
            if (node === undefined || port?.at === undefined) continue
            const key = `${node.id}\u0000${port.id}`
            const entry = found.get(key) ?? { node, port: { ...port, at: port.at }, edges: [] }
            entry.edges.push({ id, side })
            found.set(key, entry)
        }
    return [...found.values()].filter((end) => end.edges.length > 1)
}

/**
 * The nodes with every shared end split into one port per edge, each standing at the shared port's place moved along its side by the edge's offset
 * (`offsets`, 0 when it has none): the ports ELK lays the graph out with, so no two edges ever meet in one port and share its last run.
 */
const fanned = (nodes: readonly SizedNode[], ends: readonly SharedEnd[], offsets: ReadonlyMap<string, number>): readonly SizedNode[] => {
    if (ends.length === 0) return nodes
    const byNode = new Map<string, SharedEnd[]>()
    for (const end of ends) byNode.set(end.node.id, [...(byNode.get(end.node.id) ?? []), end])
    return nodes.map((node) => {
        const own = byNode.get(node.id)
        if (own === undefined || node.ports === undefined) return node
        return {
            ...node,
            ports: node.ports.flatMap((port) => {
                const end = own.find((candidate) => candidate.port.id === port.id)
                if (end === undefined) return [port]
                return end.edges.map((edge) => {
                    const by = offsets.get(fanKey(node.id, port.id, edge.id)) ?? 0
                    const at = alongY(port.side) ? { x: end.port.at.x, y: end.port.at.y + by } : { x: end.port.at.x + by, y: end.port.at.y }
                    return { id: `${port.id}${FAN}${edge.id}`, side: port.side, at }
                })
            }),
        }
    })
}

/** The top-left corner of a node in the canvas frame (a position is inside its container). */
const absoluteOf = (tree: Tree, positions: Readonly<Record<string, GraphPosition>>, id: string): GraphPosition => {
    let x = 0
    let y = 0
    for (let at: string | undefined = id; at !== undefined; at = tree.parent.get(at)) {
        x += positions[at]?.x ?? 0
        y += positions[at]?.y ?? 0
    }
    return { x, y }
}

/**
 * Where each edge of a shared end takes its own port, from a first layout run: the edges are ordered by where their other end lies along the side (so
 * none crosses another to reach its port), the edge whose other end lies most level with the port keeps the port's own place (a straight road stays
 * straight), and the others stand `gap` apart on either side of it, inside the side (12px from each corner), closer when the side is short (never under
 * `MIN_FAN`); a side too short even for that spaces them evenly over its whole length.
 */
const fanOffsets = (tree: Tree, ends: readonly SharedEnd[], first: Collected, gap: number): ReadonlyMap<string, number> => {
    const offsets = new Map<string, number>()
    const sections = new Map(first.edges.map((edge) => [edge.id, edge.sections?.[0]] as const))
    for (const end of ends) {
        const y = alongY(end.port.side)
        const corner = absoluteOf(tree, first.positions, end.node.id)
        const here = y ? corner.y + end.port.at.y : corner.x + end.port.at.x
        const far = end.edges.map((edge) => {
            const section = sections.get(edge.id)
            const other = section === undefined ? undefined : edge.side === "target" ? section.startPoint : section.endPoint
            return { edge, at: other === undefined ? here : y ? other.y : other.x }
        })
        far.sort((a, b) => a.at - b.at)
        const level = far.reduce((best, item, index) => (Math.abs(item.at - here) < Math.abs((far[best]?.at ?? here) - here) ? index : best), 0)
        const length = y ? end.node.height : end.node.width
        const own = y ? end.port.at.y : end.port.at.x
        const low = Math.min(12, own)
        const high = Math.max(length - 12, own)
        const before = level
        const after = far.length - 1 - level
        // Anchored on the level edge: the ports close up (never under MIN_FAN apart) so the run fits the side on both sides of it.
        const anchored = Math.min(gap, before > 0 ? (own - low) / before : gap, after > 0 ? (high - own) / after : gap)
        // A side too short for that: the ports spread evenly over the whole side, and the level edge gives up its place.
        const step = anchored >= MIN_FAN ? anchored : (high - low) / Math.max(1, far.length - 1)
        const start = anchored >= MIN_FAN ? own - before * step : low
        far.forEach((item, index) => offsets.set(fanKey(end.node.id, end.port.id, item.edge.id), Math.round(start + index * step - own)))
    }
    return offsets
}

/**
 * Lays a flow out with ELK's layered algorithm (see the top of this file): every node placed, every edge routed orthogonally from its port on a track of
 * its own, its words in a box of their own on that edge, a back edge round the outside. A port two or more edges share (a step several ways converge on,
 * a start that leads two places) is split into one port per edge along its side: a first run says where each edge comes from, a second lays the graph out
 * with the ports in that order, so the edges stand side by side to the border and none rides another's segment. A position is the top-left corner of a
 * node inside its container (inside the canvas for the others); a route is in the canvas frame; `ports` keeps every port the app gave at its own place.
 * The same input always gives the same layout, rounded to whole pixels.
 */
export const layoutLayered = async (nodes: readonly SizedNode[], links: readonly LinkEnds[], settings: LayoutSettings = {}): Promise<FlowLayout> => {
    const { direction = "LR", measure = estimateLabel, density = "roomy", cycles = "DEPTH_FIRST" } = settings
    engine ??= new Elk()
    const given = treeOf(nodes)
    const placed = usableLinks(nodes, links).filter((link) => !isAncestor(given, link.source, link.target) && !isAncestor(given, link.target, link.source))
    // The back edges go last, so ELK's depth-first cycle breaking meets them last and turns them, never a forward road.
    // A step graph keeps the model order (its cycle breaking reads it); the others give the back edges last.
    const ordered = density === "steps" ? placed : [...placed.filter((link) => link.back !== true), ...placed.filter((link) => link.back === true)]
    const named: readonly Named[] = ordered.map((link, index) => ({ id: link.id ?? `e${String(index)}`, link }))
    // A step graph merges the edges that share an in-port into one trunk (mergeEdges); only the other graphs split a shared end into one port per edge.
    const ends = density === "steps" ? [] : sharedEnds(given, named)
    const shared = new Set(ends.flatMap((end) => end.edges.map((edge) => fanKey(end.node.id, end.port.id, edge.id))))
    const nested = given.kids.size > 0
    // The main road is each step's first way forward (the model's order: a branch's first row, a step's first edge). Its edges are the ones ELK keeps
    // straight before any other (a long edge round the cards, a side road), so the main road stays one straight row.
    const main = new Set<string>()
    const led = new Set<string>()
    for (const { id, link } of named) {
        if (link.back === true || led.has(link.source)) continue
        led.add(link.source)
        main.add(id)
    }
    /** One ELK run with the shared ends split by `offsets`. */
    const run = async (offsets: ReadonlyMap<string, number>): Promise<Collected> => {
        const tree = treeOf(fanned(nodes, ends, offsets))
        /** The ELK end of an edge: its own split port at a shared end, else the port it names, else the node. */
        const endOf = (id: string, node: string, port: string | undefined): string => {
            if (port === undefined) return node
            if (shared.has(fanKey(node, port, id))) return portKey(node, `${port}${FAN}${id}`)
            return hasPort(tree, node, port) ? portKey(node, port) : node
        }
        const root: ElkNode = {
            id: "root",
            layoutOptions: { ...options(direction, density, cycles), ...(nested ? { "elk.hierarchyHandling": "INCLUDE_CHILDREN" } : {}) },
            children: tree.roots.map((id) => elkNode(tree, id, direction, density, cycles)),
            edges: named.map(({ id, link }) => {
                // An edge's words are a real box ELK places on that edge (a centre label: a node of its own in the layer gap, which the router keeps every
                // line off). A step graph's row edges carry none (their rows say them), so only the words a link really has take room, in either density.
                const words = link.label === undefined || link.label === "" ? undefined : measure(link.label)
                return {
                    id,
                    ...(main.has(id) ? { layoutOptions: { "elk.layered.priority.straightness": "10" } } : {}),
                    sources: [endOf(id, link.source, link.sourcePort)],
                    targets: [endOf(id, link.target, link.targetPort)],
                    ...(words === undefined || link.label === undefined
                        ? {}
                        : { labels: [{ id: `${id}::label`, text: link.label, width: words.width, height: words.height, layoutOptions: { "elk.edgeLabels.placement": "CENTER" } }] }),
                }
            }),
        }
        const found: Collected = { positions: {}, boxes: {}, ports: {}, edges: [], asides: {} }
        collect(await layoutElk(engine ?? new Elk(), root), found)
        return found
    }
    const spacing: Spacing = density === "steps" ? LAYERED_STEP_SPACING : LAYERED_SPACING
    // With no shared end one run is the layout; with some, the first run (every split port on the shared place) orders the edges for the second.
    const first = await run(new Map())
    const found = ends.length === 0 ? first : await run(fanOffsets(given, ends, first, spacing.edgeEdge))
    const routes: Record<string, Route> = {}
    for (const edge of found.edges) {
        const section = edge.sections?.[0]
        if (section === undefined) continue
        const label = edge.labels?.[0]
        const point = (p: { readonly x: number; readonly y: number }): Point => [Math.round(p.x), Math.round(p.y)]
        routes[edge.id] = {
            points: tidy([point(section.startPoint), ...(section.bendPoints ?? []).map(point), point(section.endPoint)]),
            ...(label?.x === undefined || label.y === undefined ? {} : { label: { x: Math.round(label.x), y: Math.round(label.y), width: Math.round(label.width ?? 0), height: Math.round(label.height ?? 0) } }),
        }
    }
    // A step graph's trunk: of the routes that end at one in-port, the first (the model's order) carries the arrow, the others join it (`end: "join"`).
    if (density === "steps") {
        const into = new Map<string, string>()
        for (const { id, link } of named) {
            const key = `${link.target}\u0000${link.targetPort ?? ""}`
            const first = into.get(key)
            const route = routes[id]
            if (route === undefined) continue
            if (first === undefined) into.set(key, id)
            else routes[id] = { ...route, end: "join" }
        }
    }
    // The split ports are the layout's own: the app reads every port it gave, a shared one at its own place.
    const ports = Object.fromEntries(Object.entries(found.ports).filter(([key]) => !key.includes(FAN)))
    for (const end of ends) ports[portKey(end.node.id, end.port.id)] = { x: Math.round(end.port.at.x), y: Math.round(end.port.at.y) }
    const asides = Object.fromEntries(
        Object.entries(found.asides).map(([id, room]) => {
            const corner = absoluteOf(given, found.positions, id)
            return [id, { ...room, x: corner.x + room.x, y: corner.y + room.y }] as const
        }),
    )
    return { positions: found.positions, boxes: found.boxes, routes, ports, ...(Object.keys(asides).length === 0 ? {} : { asides }) }
}

/** What overlaps on a laid-out drawing. */
export type OverlapKind = "node-node" | "edge-node" | "label-node" | "label-edge" | "label-label" | "edge-edge"

export interface Overlap {
    readonly kind: OverlapKind
    /** The ids of the two things that overlap (a node, an edge, or an edge's label as `<edge id>::label`). */
    readonly a: string
    readonly b: string
}

interface Rect {
    readonly l: number
    readonly t: number
    readonly r: number
    readonly b: number
}

const inset = (rect: Rect, by: number): Rect => ({ l: rect.l + by, t: rect.t + by, r: rect.r - by, b: rect.b - by })
const meets = (a: Rect, b: Rect): boolean => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b
const runRect = (a: Point, b: Point): Rect => ({ l: Math.min(a[0], b[0]), t: Math.min(a[1], b[1]), r: Math.max(a[0], b[0]), b: Math.max(a[1], b[1]) })
/** A straight run meets a box when it passes through its inside (a run along its border, or ending on it, does not). */
const runMeets = (a: Point, b: Point, rect: Rect): boolean => {
    if (a[1] === b[1]) return a[1] > rect.t && a[1] < rect.b && Math.max(a[0], b[0]) > rect.l && Math.min(a[0], b[0]) < rect.r
    if (a[0] === b[0]) return a[0] > rect.l && a[0] < rect.r && Math.max(a[1], b[1]) > rect.t && Math.min(a[1], b[1]) < rect.b
    return meets(runRect(a, b), rect)
}
const runsOf = (points: readonly Point[]): (readonly [Point, Point])[] => points.slice(1).map((point, index) => [points[index] ?? point, point] as const)

/** Two straight runs that lie on one line and share more than `by` of it. */
const runsShare = (a: readonly [Point, Point], b: readonly [Point, Point], by: number): boolean => {
    const [a0, a1] = a
    const [b0, b1] = b
    if (a0[1] === a1[1] && b0[1] === b1[1] && a0[1] === b0[1]) return Math.min(Math.max(a0[0], a1[0]), Math.max(b0[0], b1[0])) - Math.max(Math.min(a0[0], a1[0]), Math.min(b0[0], b1[0])) > by
    if (a0[0] === a1[0] && b0[0] === b1[0] && a0[0] === b0[0]) return Math.min(Math.max(a0[1], a1[1]), Math.max(b0[1], b1[1])) - Math.max(Math.min(a0[1], a1[1]), Math.min(b0[1], b1[1])) > by
    return false
}

/**
 * Every overlap on a laid-out drawing (the proof of `layoutLayered`, and a check an app may run on its own graph): two nodes that meet; an edge that runs
 * through a node (the containers an edge's ends sit in are its own to cross); a label on a node, on any edge's line or on another label; two edges that run
 * along one line for more than 2px, unless they leave one port or enter one port (a shared trunk). Empty when nothing overlaps.
 */
export const findOverlaps = (nodes: readonly SizedNode[], links: readonly LinkEnds[], layout: FlowLayout): readonly Overlap[] => {
    const tree = treeOf(nodes)
    const absolute = (id: string): GraphPosition => {
        let x = 0
        let y = 0
        for (let at: string | undefined = id; at !== undefined; at = tree.parent.get(at)) {
            const p = layout.positions[at]
            x += p?.x ?? 0
            y += p?.y ?? 0
        }
        return { x, y }
    }
    const rects = new Map<string, Rect>()
    for (const node of nodes) {
        const at = absolute(node.id)
        const box = layout.boxes[node.id] ?? { width: node.width, height: node.height }
        rects.set(node.id, { l: at.x, t: at.y, r: at.x + box.width, b: at.y + box.height })
    }
    const isContainer = (id: string): boolean => (tree.kids.get(id)?.length ?? 0) > 0
    const leaves = nodes.filter((node) => !isContainer(node.id))
    const found: Overlap[] = []
    for (let i = 0; i < nodes.length; i += 1)
        for (let j = i + 1; j < nodes.length; j += 1) {
            const a = nodes[i]
            const b = nodes[j]
            if (a === undefined || b === undefined || isAncestor(tree, a.id, b.id) || isAncestor(tree, b.id, a.id)) continue
            const ra = rects.get(a.id)
            const rb = rects.get(b.id)
            if (ra !== undefined && rb !== undefined && meets(ra, rb)) found.push({ kind: "node-node", a: a.id, b: b.id })
        }
    const byId = new Map(links.flatMap((link) => (link.id === undefined ? [] : [[link.id, link] as const])))
    const routed = Object.entries(layout.routes).map(([id, route]) => ({ id, link: byId.get(id), runs: runsOf(route.points), label: route.label }))
    for (const edge of routed) {
        // An edge may cross the frames its own ends sit in, never another node.
        const own = new Set<string>()
        for (const end of [edge.link?.source, edge.link?.target]) for (let at = end === undefined ? undefined : tree.parent.get(end); at !== undefined; at = tree.parent.get(at)) own.add(at)
        for (const node of nodes) {
            if (own.has(node.id)) continue
            const rect = rects.get(node.id)
            // A frame the edge has no end in, like a card, is never crossed.
            if (rect !== undefined && edge.runs.some(([a, b]) => runMeets(a, b, inset(rect, 1)))) found.push({ kind: "edge-node", a: edge.id, b: node.id })
        }
    }
    const labels = routed.flatMap((edge) => (edge.label === undefined ? [] : [{ id: `${edge.id}::label`, edge: edge.id, rect: { l: edge.label.x, t: edge.label.y, r: edge.label.x + edge.label.width, b: edge.label.y + edge.label.height } }]))
    for (const label of labels) {
        for (const node of leaves) {
            const rect = rects.get(node.id)
            if (rect !== undefined && meets(inset(label.rect, 1), rect)) found.push({ kind: "label-node", a: label.id, b: node.id })
        }
        for (const edge of routed) if (edge.runs.some(([a, b]) => runMeets(a, b, inset(label.rect, 1)))) found.push({ kind: "label-edge", a: label.id, b: edge.id })
    }
    for (let i = 0; i < labels.length; i += 1)
        for (let j = i + 1; j < labels.length; j += 1) {
            const a = labels[i]
            const b = labels[j]
            if (a !== undefined && b !== undefined && meets(a.rect, b.rect)) found.push({ kind: "label-label", a: a.id, b: b.id })
        }
    const endKey = (link: LinkEnds | undefined, side: "source" | "target"): string | undefined => (link === undefined ? undefined : side === "source" ? `${link.source}:${link.sourcePort ?? ""}` : `${link.target}:${link.targetPort ?? ""}`)
    for (let i = 0; i < routed.length; i += 1)
        for (let j = i + 1; j < routed.length; j += 1) {
            const a = routed[i]
            const b = routed[j]
            if (a === undefined || b === undefined) continue
            // Edges that leave one port or enter one port share a trunk there: that is one line, drawn once.
            if (endKey(a.link, "source") === endKey(b.link, "source") || endKey(a.link, "target") === endKey(b.link, "target")) continue
            if (a.runs.some((ra) => b.runs.some((rb) => runsShare(ra, rb, 2)))) found.push({ kind: "edge-edge", a: a.id, b: b.id })
        }
    return found
}
