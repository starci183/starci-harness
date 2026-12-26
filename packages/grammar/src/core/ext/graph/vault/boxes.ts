import type { GraphViewNodeKind } from "./model.js"

/**
 * The model of `KnowledgeGraph` (0.64.46): the boxes the server laid out and the pure rules the canvas draws them by. No React, no DOM.
 *
 * The SERVER lays the graph out and keeps every box apart; the canvas draws each one at the box it was given. The one exception (`fitTitles`): a title
 * that does not fit one line of its box takes two, the box grows to hold them and only the boxes it would then meet are nudged apart; a title longer
 * than two lines is cut with an ellipsis.
 */

/** One node of the knowledge graph: a box the server reserved, `x` and `y` its CENTRE, `width` and `height` its exact size. */
export type KnowledgeGraphNode = {
    readonly id: string
    readonly kind: GraphViewNodeKind
    /** The full title: drawn on one line, or two when one does not hold it, cut with an ellipsis past that, whole in the node's tooltip. */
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

/** The title's line (text-sm on a 20 line), the widest a two-line title is widened to, and the least gap kept between two boxes that had to move. */
const TITLE_LINE = 20
const TITLE_MAX = 180
const BOX_GAP = 8
/** Added to every measured width, so a rounded pixel never costs a line. */
const TITLE_SLACK = 2

/** How many lines `text` takes at `room` wide, broken at spaces (a word wider than the line breaks inside). */
const titleLines = (text: string, room: number, measure: (words: string) => number): number => {
    let lines = 1
    let line = ""
    for (const word of text.split(/\s+/).filter((part) => part !== "")) {
        const next = line === "" ? word : `${line} ${word}`
        if (measure(next) <= room) {
            line = next
            continue
        }
        if (line !== "") lines += 1
        lines += Math.max(0, Math.ceil(measure(word) / room) - 1)
        line = word
    }
    return lines
}

/** Pushes the boxes that would meet apart along the axis they overlap least, half each, until none does (at most 200 passes). Moves them in place. */
const pushApart = (boxes: { x: number; y: number; readonly width: number; readonly height: number }[]): void => {
    for (let pass = 0; pass < 200; pass += 1) {
        let moved = false
        for (let i = 0; i < boxes.length; i += 1)
            for (let j = i + 1; j < boxes.length; j += 1) {
                const a = boxes[i]
                const b = boxes[j]
                if (a === undefined || b === undefined) continue
                const across = (a.width + b.width) / 2 + BOX_GAP - Math.abs(a.x - b.x)
                const along = (a.height + b.height) / 2 + BOX_GAP - Math.abs(a.y - b.y)
                if (across <= 0.01 || along <= 0.01) continue
                if (across < along) {
                    const push = (across / 2) * (a.x <= b.x ? 1 : -1)
                    a.x -= push
                    b.x += push
                } else {
                    const push = (along / 2) * (a.y <= b.y ? 1 : -1)
                    a.y -= push
                    b.y += push
                }
                moved = true
            }
        if (!moved) break
    }
}

/**
 * The box of every node at the chosen node size (the settings' `nodeSize`): its kind's box, scaled about its centre. Larger boxes that would meet are
 * pushed apart; at 1 and below no centre moves.
 */
export const sizeNodes = (nodes: readonly KnowledgeGraphNode[], scale: number): readonly KnowledgeGraphNode[] => {
    const boxes = nodes.map((node) => {
        const size = knowledgeNodeSize(node)
        return { ...node, width: size.width * scale, height: size.height * scale }
    })
    if (scale > 1) pushApart(boxes)
    return boxes
}

/**
 * The nodes with every long title given two lines: a box whose title does not fit one line is made tall enough for two (and, when two lines at its width
 * still cut it, widened up to `TITLE_MAX` of title), then the boxes that would meet are pushed apart along the axis they overlap least, half each, until
 * none does. `wrapped` holds the ids drawn on two lines. A graph whose titles all fit comes back as it was given.
 */
export const fitTitles = (nodes: readonly KnowledgeGraphNode[], measure: (words: string) => number): { readonly nodes: readonly KnowledgeGraphNode[]; readonly wrapped: ReadonlySet<string> } => {
    const wrapped = new Set<string>()
    const boxes = nodes.map((node) => {
        const size = knowledgeNodeSize(node)
        const kind = KNOWLEDGE_GRAPH_BOX[node.kind]
        const chrome = 2 * kind.padding + kind.icon + kind.gap + TITLE_SLACK
        const room = Math.max(1, size.width - chrome)
        if (measure(node.label) <= room) return { node, x: node.x, y: node.y, ...size }
        wrapped.add(node.id)
        let title = room
        while (title < TITLE_MAX && titleLines(node.label, title, measure) > 2) title += 4
        return { node, x: node.x, y: node.y, width: Math.max(size.width, Math.ceil(title) + chrome), height: Math.max(size.height, 2 * TITLE_LINE + kind.padding) }
    })
    if (wrapped.size === 0) return { nodes, wrapped }
    pushApart(boxes)
    return { nodes: boxes.map((box) => ({ ...box.node, x: box.x, y: box.y, width: box.width, height: box.height })), wrapped }
}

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
