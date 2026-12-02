import type { GraphViewNodeKind } from "./model.js"

/**
 * The model of `KnowledgeGraph` (0.64.46): the boxes the server laid out and the pure rules the canvas draws them by. No React, no DOM.
 *
 * The SERVER lays the graph out and keeps every box apart; the canvas never lays out or moves a node, it draws each one exactly at the box it
 * was given and fits the content inside it (cut with an ellipsis).
 */

/** One node of the knowledge graph: a box the server reserved, `x` and `y` its CENTRE, `width` and `height` its exact size. */
export type KnowledgeGraphNode = {
    readonly id: string
    readonly kind: GraphViewNodeKind
    /** The full title: drawn on one line, cut with an ellipsis inside the box, whole in the node's tooltip. */
    readonly label: string
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
    /** The note open now: the accent ring. */
    readonly isCurrent?: boolean
    /** The note's tags, without "#", for the tag filter and `tag:` groups. */
    readonly tags?: readonly string[]
    /** The folder path of the node ("Dịch vụ/Bảng giá"), for `path:` groups. */
    readonly path?: string
    /** `danger`: the node failed (a note whose read failed): the danger soft pair. */
    readonly tone?: "danger"
}

/**
 * THE BOX RULE (the server sizes every box by it). A note is a card: the inline step (8) of padding on both sides, the round 20 IconTile, the
 * inline step (8), then the title at text-sm (14 on a 20 line). A record or a file is a chip: the inline step (8) on both sides, the 16 glyph,
 * the identity step (4), then the name at text-sm. Every box is at least the minimum of its kind; a box narrower than its title cuts the title.
 */
export const KNOWLEDGE_GRAPH_BOX = {
    note: { minWidth: 64, minHeight: 32, padding: 8, icon: 20, gap: 8 },
    record: { minWidth: 56, minHeight: 28, padding: 8, icon: 16, gap: 4 },
    file: { minWidth: 56, minHeight: 28, padding: 8, icon: 16, gap: 4 },
} as const satisfies Record<GraphViewNodeKind, { readonly minWidth: number; readonly minHeight: number; readonly padding: number; readonly icon: number; readonly gap: number }>

/** The box a node is drawn in: the server's, raised to its kind's minimum (a smaller box would cut the icon). */
export const knowledgeNodeSize = (node: Pick<KnowledgeGraphNode, "kind" | "width" | "height">): { readonly width: number; readonly height: number } => {
    const least = KNOWLEDGE_GRAPH_BOX[node.kind]
    return { width: Math.max(least.minWidth, node.width), height: Math.max(least.minHeight, node.height) }
}

type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/** Where the line from a box's centre toward (dx, dy) leaves its rectangle, measured from the centre. */
export const rectExit = (width: number, height: number, dx: number, dy: number): number => {
    const length = Math.hypot(dx, dy)
    if (length === 0) return 0
    const sx = dx === 0 ? Number.POSITIVE_INFINITY : width / 2 / Math.abs(dx)
    const sy = dy === 0 ? Number.POSITIVE_INFINITY : height / 2 / Math.abs(dy)
    return Math.min(sx, sy) * length
}

/**
 * A link's line on the floating rule: the centre-to-centre line cut where it crosses each node's rectangle, so it starts and ends ON the two
 * borders. `gap` more at the target leaves room for an arrowhead. Null when the boxes touch or overlap along the line (nothing to draw).
 */
export const knowledgeEdgeLine = (source: Box, target: Box, gap = 0): { readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number } | null => {
    const dx = target.x - source.x
    const dy = target.y - source.y
    const length = Math.hypot(dx, dy)
    if (length === 0) return null
    const from = rectExit(source.width, source.height, dx, dy)
    const to = rectExit(target.width, target.height, dx, dy) + gap
    if (from + to >= length) return null
    const ux = dx / length
    const uy = dy / length
    return { x1: source.x + ux * from, y1: source.y + uy * from, x2: target.x - ux * to, y2: target.y - uy * to }
}

/** The ids of a node and its direct neighbours (the hover lights them, dims the rest). */
export const neighbourIds = (id: string, edges: readonly { readonly source: string; readonly target: string }[]): ReadonlySet<string> => {
    const set = new Set<string>([id])
    for (const edge of edges) {
        if (edge.source === id) set.add(edge.target)
        if (edge.target === id) set.add(edge.source)
    }
    return set
}
