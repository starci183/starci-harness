import { foldAccents } from "../../../fuzzy.js"

/**
 * The model of a vault's graph view (0.64.43): the nodes and links the server laid out, the settings the person changes, and the pure rules
 * the view draws them by (which nodes show, what colour a group gives, where a link stops). No React, no DOM.
 */

/** What a node is: a note (a circle), a record of the app's data (a rounded square) or a file (a small square). */
export type GraphViewNodeKind = "note" | "record" | "file"

/** One node, at the place the server gave it. `x` and `y` are its centre; `radius` its half size (a square's half side). */
export type GraphViewNode = {
    readonly id: string
    readonly kind: GraphViewNodeKind
    /** The name under the node, drawn as given (the server already cut it). */
    readonly label: string
    readonly radius: number
    readonly x: number
    readonly y: number
    /** The note open now: drawn in the accent colour. */
    readonly isCurrent?: boolean
    /** The note's tags, without "#", for the tag filter and `tag:` groups. */
    readonly tags?: readonly string[]
    /** The folder path of the node ("Dịch vụ/Bảng giá"), for `path:` groups. */
    readonly path?: string
    /** `danger`: the node failed (a note whose read failed). */
    readonly tone?: "danger"
}

export type GraphViewEdge = { readonly source: string; readonly target: string }

/** The box the server laid the nodes in, label boxes included: the view fits it on load. */
export type GraphViewBounds = { readonly left: number; readonly top: number; readonly width: number; readonly height: number }

/** The categorical colours a group may take: Grammar's tones, in their order. */
export const GRAPH_VIEW_COLOURS = ["accent", "info", "success", "warning", "danger"] as const
export type GraphViewColour = (typeof GRAPH_VIEW_COLOURS)[number]

/** A colour group: the nodes its query matches take its colour (the first matching group wins). */
export type GraphViewGroup = {
    /** `path:<words>` matches the node's path, `tag:<tag>` one of its tags, anything else every word in its label; accents ignored. */
    readonly query: string
    readonly colour: GraphViewColour
}

/** What the person set in the settings panel. Filters, groups, labels, arrows and node size the view applies; the forces it only reports. */
export type GraphViewSettings = {
    /** Only the nodes whose label or path holds these words. */
    readonly search: string
    readonly showRecords: boolean
    readonly showFiles: boolean
    /** Nodes with no link drawn. */
    readonly showOrphans: boolean
    /** Only the nodes that carry this tag (without "#"); empty for every node. */
    readonly tagFilter: string
    readonly groups: readonly GraphViewGroup[]
    readonly showLabels: boolean
    readonly showArrows: boolean
    /** The size of the drawn nodes, 0.5 to 2, default 1: a factor on the size the server gave, applied by the view. */
    readonly nodeSize: number
    /** Below this zoom the labels hide (none: always shown when `showLabels`). */
    readonly labelZoom?: number
    /** The forces of the server's layout, 0.2 to 3, default 1. */
    readonly repel: number
    readonly linkDistance: number
    readonly centre: number
}

export const GRAPH_VIEW_DEFAULT_SETTINGS: GraphViewSettings = {
    search: "",
    showRecords: true,
    showFiles: true,
    showOrphans: true,
    tagFilter: "",
    groups: [],
    showLabels: true,
    showArrows: false,
    nodeSize: 1,
    repel: 1,
    linkDistance: 1,
    centre: 1,
}

/** The settings that change the server's layout: a change of one of them asks the app for a new layout. */
export const GRAPH_VIEW_LAYOUT_KEYS = ["repel", "linkDistance", "centre"] as const

/** The label's line box: its top `LABEL_GAP` under the node, `LABEL_LINE` tall (the text 12, centred in it). */
export const GRAPH_VIEW_LABEL = { gap: 4, line: 16, size: 12 } as const

const stripHash = (tag: string): string => tag.replace(/^#/u, "")

/** What the filters and the groups read of a node: any graph's node (GraphView's, KnowledgeGraph's) carries them. */
export type GraphFilterable = Pick<GraphViewNode, "id" | "kind" | "label" | "isCurrent" | "tags" | "path">

/** True when a group's query matches the node. */
export const matchGraphGroup = (node: Pick<GraphViewNode, "label" | "tags" | "path">, query: string): boolean => {
    const trimmed = query.trim()
    if (trimmed === "") return false
    const lower = trimmed.toLowerCase()
    if (lower.startsWith("path:")) {
        const words = foldAccents(trimmed.slice(5)).trim()
        return words !== "" && foldAccents(node.path ?? "").includes(words)
    }
    if (lower.startsWith("tag:")) {
        const tag = foldAccents(stripHash(trimmed.slice(4).trim()))
        return tag !== "" && (node.tags ?? []).some((each) => foldAccents(stripHash(each)) === tag || foldAccents(stripHash(each)).startsWith(`${tag}/`))
    }
    const label = foldAccents(node.label)
    return foldAccents(trimmed)
        .split(/\s+/u)
        .every((word) => label.includes(word))
}

/** The colour of the first group that matches the node, if any. */
export const groupColourOf = (node: Pick<GraphViewNode, "label" | "tags" | "path">, groups: readonly GraphViewGroup[]): GraphViewColour | undefined => groups.find((group) => matchGraphGroup(node, group.query))?.colour

/** The nodes and links the settings let through: kind, search and tag filters first, then (without orphans) only nodes on a remaining link. */
export const visibleGraph = <N extends GraphFilterable>(nodes: readonly N[], edges: readonly GraphViewEdge[], settings: GraphViewSettings): { readonly nodes: N[]; readonly edges: GraphViewEdge[] } => {
    const search = foldAccents(settings.search.trim())
    const tag = foldAccents(stripHash(settings.tagFilter.trim()))
    let shown = nodes.filter((node) => {
        if (node.kind === "record" && !settings.showRecords) return false
        if (node.kind === "file" && !settings.showFiles) return false
        if (search !== "" && !foldAccents(`${node.label} ${node.path ?? ""}`).includes(search)) return false
        if (tag !== "" && !(node.tags ?? []).some((each) => foldAccents(stripHash(each)) === tag || foldAccents(stripHash(each)).startsWith(`${tag}/`))) return false
        return true
    })
    let ids = new Set(shown.map((node) => node.id))
    const links = edges.filter((edge) => edge.source !== edge.target && ids.has(edge.source) && ids.has(edge.target))
    if (!settings.showOrphans) {
        const linked = new Set(links.flatMap((edge) => [edge.source, edge.target]))
        shown = shown.filter((node) => linked.has(node.id) || node.isCurrent === true)
        ids = new Set(shown.map((node) => node.id))
    }
    return { nodes: shown, edges: links.filter((edge) => ids.has(edge.source) && ids.has(edge.target)) }
}

/** True when the drawn graph falls into two or more clusters no link joins (a node alone is one): only then does the pull to the centre move anything. */
export const hasSeveralClusters = (nodes: readonly Pick<GraphViewNode, "id">[], edges: readonly GraphViewEdge[]): boolean => {
    const first = nodes[0]
    if (first === undefined) return false
    const linked = new Map<string, string[]>()
    for (const edge of edges) {
        linked.set(edge.source, [...(linked.get(edge.source) ?? []), edge.target])
        linked.set(edge.target, [...(linked.get(edge.target) ?? []), edge.source])
    }
    const reached = new Set<string>([first.id])
    // a Set yields what is added while it is walked, so this visits the whole cluster of the first node
    for (const id of reached) for (const next of linked.get(id) ?? []) reached.add(next)
    return nodes.some((node) => !reached.has(node.id))
}

/** How far from a node's centre a line toward (dx, dy) leaves it: the rim of a circle, the edge of a square. */
export const rimDistance = (kind: GraphViewNodeKind, radius: number, dx: number, dy: number): number => {
    if (kind === "note") return radius
    const ax = Math.abs(dx)
    const ay = Math.abs(dy)
    if (ax === 0 && ay === 0) return radius
    return radius / Math.max(ax, ay) * Math.hypot(dx, dy)
}

/** A link's line, from the source's edge to the target's edge (`gap` more at the target for an arrowhead); null when the two overlap. */
export const edgeLine = (
    source: Pick<GraphViewNode, "kind" | "radius"> & { readonly x: number; readonly y: number },
    target: Pick<GraphViewNode, "kind" | "radius"> & { readonly x: number; readonly y: number },
    gap = 0,
): { readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number } | null => {
    const dx = target.x - source.x
    const dy = target.y - source.y
    const length = Math.hypot(dx, dy)
    if (length === 0) return null
    const from = rimDistance(source.kind, source.radius, dx, dy)
    const to = rimDistance(target.kind, target.radius, dx, dy) + gap
    if (from + to >= length) return null
    const ux = dx / length
    const uy = dy / length
    return { x1: source.x + ux * from, y1: source.y + uy * from, x2: target.x - ux * to, y2: target.y - uy * to }
}
