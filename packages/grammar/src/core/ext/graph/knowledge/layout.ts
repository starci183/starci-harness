import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationLinkDatum, type SimulationNodeDatum } from "d3-force"
import type { KnowledgeCluster, KnowledgeItem, KnowledgeLink } from "./types.js"

/** The smallest and the largest bubble radius, in graph units; the busiest item gets the largest. */
export const MIN_RADIUS = 11
export const MAX_RADIUS = 28
/** The gap kept between two bubbles, and between a name and a bubble or another name. */
export const BUBBLE_GAP = 6
export const LABEL_GAP = 8
export const LABEL_HEIGHT = 26
/**
 * A bubble's own name, drawn under it when the map shows names (`showNames`): one caption line (the Common caption ramp's 1rem line), `ITEM_NAME_GAP`
 * below the rim, at most `ITEM_NAME_WIDTH` wide (longer words end in an ellipsis). The width is the bubble's spacing: with names on, every bubble owns a
 * footprint as wide as its name and as tall as the bubble plus its name, and no two footprints come closer than `BUBBLE_GAP`, so a name never meets a
 * bubble or another name.
 */
export const ITEM_NAME_WIDTH = 112
export const ITEM_NAME_HEIGHT = 16
export const ITEM_NAME_GAP = 4
/** The empty margin around the whole map. */
export const MAP_PADDING = 32
const TICKS = 320
/** Extra room kept on top of every gap, so that rounding the output to a tenth never brings two things closer than the gap. */
const SLACK = 0.3

export interface Bubble {
    readonly id: string
    /** The centre. */
    readonly x: number
    readonly y: number
    readonly r: number
}

export interface LabelBox {
    readonly id: string
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
}

export interface KnowledgeLayout {
    readonly bubbles: readonly Bubble[]
    /** One name per cluster that has bubbles, with its own box. */
    readonly labels: readonly LabelBox[]
    /** With `names` on, one box per bubble (its id), centred under it, where its own name is drawn; empty otherwise. */
    readonly names: readonly LabelBox[]
    /** In the placed layout, one region per cluster that has bubbles (its id): the rounded box drawn around its bubbles, its name inside at the top; empty in the force layout. */
    readonly regions: readonly LabelBox[]
    readonly width: number
    readonly height: number
}

interface Body extends SimulationNodeDatum {
    id: string
    r: number
    cx: number
    cy: number
}

interface Box {
    l: number
    t: number
    r: number
    b: number
}

/**
 * The width of a cluster's name box: the words at the caption size, over-estimated, plus everything the pill draws beside them (2 x 12px padding, the 8px
 * dot, the 8px gap, 2px of border: 42px), so a short name ("Giá") is never cut; only a name past 220px ends in an ellipsis.
 */
export const labelWidth = (name: string): number => Math.min(220, Math.ceil(name.length * 7.6 + 44))

/** The radius of a bubble from its use count, by area: an item used twice as much covers twice the ground. */
export const radiusOf = (weight: number, most: number): number => MIN_RADIUS + (MAX_RADIUS - MIN_RADIUS) * Math.sqrt(Math.max(0, weight) / Math.max(1, most))

/** Every line of the map once: each item to its source, then each link, an unordered pair kept only the first time it is met and never an item to itself. */
export const linePairs = (items: readonly KnowledgeItem[], links: readonly KnowledgeLink[]): readonly (readonly [string, string])[] => {
    const seen = new Set<string>()
    const ids = new Set(items.map((item) => item.id))
    const pairs: (readonly [string, string])[] = []
    const add = (from: string, to: string): void => {
        if (from === to || !ids.has(from) || !ids.has(to)) return
        const key = JSON.stringify(from < to ? [from, to] : [to, from])
        if (seen.has(key)) return
        seen.add(key)
        pairs.push([from, to])
    }
    for (const item of items) if (item.sourceId !== undefined) add(item.id, item.sourceId)
    for (const link of links) add(link.from, link.to)
    return pairs
}

/**
 * The lines that pull their two ends together while the map is laid out: each item's line to its source and every undirected link, never a directed one.
 * A directed link is a reading of order (learn `from` before `to`), not of belonging: pulling by it would drag a bubble out of its own cluster toward a
 * prerequisite in another, so it is drawn but never pulls. A pair given both undirected and directed keeps the pull of its undirected link.
 */
export const pullPairs = (items: readonly KnowledgeItem[], links: readonly KnowledgeLink[]): readonly (readonly [string, string])[] =>
    linePairs(
        items,
        links.filter((link) => link.directed !== true),
    )

/** The key of one end of a line: the ordered pair "from, to", so the head at `to` of a directed link is told apart from the head at `from` of its reverse. */
export const headKey = (from: string, to: string): string => JSON.stringify([from, to])

/**
 * The arrowheads of the map: one key (`headKey(from, to)`) per directed link, meaning a head is drawn at `to` on the line between the two, whichever way
 * `linePairs` kept that line. An undirected link and an item's line to its source add none, so a pair given once directed and once not draws one head.
 */
export const lineHeads = (links: readonly KnowledgeLink[]): ReadonlySet<string> => new Set(links.filter((link) => link.directed === true && link.from !== link.to).map((link) => headKey(link.from, link.to)))

const meets = (a: Box, b: Box): boolean => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b
const grown = (b: Box, by: number): Box => ({ l: b.l - by, t: b.t - by, r: b.r + by, b: b.b + by })
const circleMeets = (x: number, y: number, r: number, box: Box): boolean => {
    const nx = Math.max(box.l, Math.min(x, box.r))
    const ny = Math.max(box.t, Math.min(y, box.b))
    return (x - nx) ** 2 + (y - ny) ** 2 < r * r
}

/**
 * The ground one bubble owns with names on, around its centre: the bubble and the name under it, as wide as the wider of the two. The final pass keeps
 * every two footprints `BUBBLE_GAP` apart.
 */
const footprint = (r: number): Box => ({ l: -Math.max(r, ITEM_NAME_WIDTH / 2), t: -r, r: Math.max(r, ITEM_NAME_WIDTH / 2), b: r + ITEM_NAME_GAP + ITEM_NAME_HEIGHT })

/** The box of a bubble's own name: under its rim, centred on it. */
const nameBox = (x: number, y: number, r: number): Box => ({ l: x - ITEM_NAME_WIDTH / 2, t: y + r + ITEM_NAME_GAP, r: x + ITEM_NAME_WIDTH / 2, b: y + r + ITEM_NAME_GAP + ITEM_NAME_HEIGHT })

/**
 * Where each cluster stands: a lone one at the origin, otherwise a wide grid (one row up to four clusters, two rows for five to eight, and so on; at most
 * `maxColumns` across, so a phone gets a tall grid it reads top-down) whose columns are as wide as the widest cluster or cluster name in them and whose rows are
 * as tall as the largest cluster in them; the last row is centred. A wide map is the one that fits a wide panel.
 */
const centres = (reach: readonly number[], names: readonly number[], maxColumns: number): [number, number][] => {
    const n = reach.length
    if (n === 1) return [[0, 0]]
    const cols = Math.max(1, Math.min(maxColumns, Math.ceil(n / Math.max(1, Math.round(Math.sqrt(n / 2.2))))))
    const rows = Math.ceil(n / cols)
    const room = (r: number): number => 2 * r + 44
    const across = (i: number): number => Math.max(room(reach[i] ?? 0), (names[i] ?? 0) + 2 * LABEL_GAP)
    const colWidth = Array.from({ length: cols }, (_, c) => Math.max(...reach.map((_, i) => i).filter((i) => i % cols === c).map(across)))
    const rowHeight = Array.from({ length: rows }, (_, r) => Math.max(...reach.filter((_, i) => Math.floor(i / cols) === r).map(room)) + 36)
    const total = colWidth.reduce((a, b) => a + b, 0)
    const tall = rowHeight.reduce((a, b) => a + b, 0)
    return reach.map((_, i) => {
        const r = Math.floor(i / cols)
        const c = i % cols
        const inRow = Math.min(cols, n - r * cols)
        const used = colWidth.slice(0, inRow).reduce((a, b) => a + b, 0)
        const x = (total - used) / 2 + colWidth.slice(0, c).reduce((a, b) => a + b, 0) + (colWidth[c] ?? 0) / 2 - total / 2
        const y = rowHeight.slice(0, r).reduce((a, b) => a + b, 0) + (rowHeight[r] ?? 0) / 2 - tall / 2
        return [x, y] as [number, number]
    })
}

/**
 * Lays out the knowledge map: the clusters on a wide grid (at most `options.maxColumns` across), each bubble pulled to its cluster's centre, a fact drawn toward
 * its source and an item toward the other end of an undirected link (`pullPairs`: a directed link never pulls), no two bubbles allowed to touch. With
 * `options.names`, each bubble's own name is placed under it and the bubble's collision grows by it (its footprint, `ITEM_NAME_WIDTH` wide), so no name
 * meets a bubble or another name; without it the layout is the one it always was.
 * Pure and seeded: the start is computed from the order of the input (a sunflower spiral per cluster) and d3-force runs a fixed number of ticks on a fixed random
 * source, so the same input gives the same positions every time. Cluster names are placed last, each above its cluster, clear of every bubble and every other name.
 */
export const layoutKnowledge = (
    clusters: readonly KnowledgeCluster[],
    items: readonly KnowledgeItem[],
    options: { readonly links?: readonly KnowledgeLink[]; readonly maxColumns?: number; readonly names?: boolean } = {},
): KnowledgeLayout => {
    const named = options.names === true
    const most = items.reduce((max, item) => Math.max(max, item.weight), 0)
    const clusterIds = new Set(clusters.map((cluster) => cluster.id))
    const known = items.filter((item) => clusterIds.has(item.clusterId))
    const byCluster = new Map<string, KnowledgeItem[]>()
    for (const item of known) byCluster.set(item.clusterId, [...(byCluster.get(item.clusterId) ?? []), item])
    const live = clusters.filter((cluster) => (byCluster.get(cluster.id)?.length ?? 0) > 0)
    if (live.length === 0) return { bubbles: [], labels: [], names: [], regions: [], width: 0, height: 0 }

    // The ground a cluster needs: its bubbles' circles, or with names on their footprints (each bubble and its name), at the packing a force run reaches.
    const ground = (r: number): number => {
        if (!named) return Math.PI * (r + BUBBLE_GAP) ** 2
        const own = footprint(r)
        return (own.r - own.l + BUBBLE_GAP) * (own.b - own.t + BUBBLE_GAP)
    }
    const reach = live.map((cluster) => {
        const area = (byCluster.get(cluster.id) ?? []).reduce((sum, item) => sum + ground(radiusOf(item.weight, most)), 0)
        return Math.sqrt(area / 0.62 / Math.PI)
    })
    const where = centres(
        reach,
        live.map((cluster) => labelWidth(cluster.name)),
        options.maxColumns ?? Number.POSITIVE_INFINITY,
    )

    const bodies: Body[] = []
    const members = new Map<string, Body[]>()
    live.forEach((cluster, at) => {
        const [cx, cy] = where[at] ?? [0, 0]
        const own: Body[] = []
        ;(byCluster.get(cluster.id) ?? []).forEach((item, index) => {
            const spread = 9 * Math.sqrt(index + 1)
            const angle = index * 2.399963229728653
            own.push({ id: item.id, r: radiusOf(item.weight, most), cx, cy, x: cx + Math.cos(angle) * spread, y: cy + Math.sin(angle) * spread })
        })
        members.set(cluster.id, own)
        bodies.push(...own)
    })
    const byId = new Map(bodies.map((body) => [body.id, body] as const))
    const links: SimulationLinkDatum<Body>[] = pullPairs(known, options.links ?? []).flatMap(([from, to]) => {
        const a = byId.get(from)
        const b = byId.get(to)
        return a === undefined || b === undefined ? [] : [{ source: a, target: b }]
    })

    const simulation = forceSimulation(bodies)
        .randomSource(() => 0.5)
        .force("x", forceX<Body>((body) => body.cx).strength(0.12))
        .force("y", forceY<Body>((body) => body.cy).strength(0.12))
        .force("charge", forceManyBody<Body>().strength(-14))
        .force(
            "link",
            forceLink<Body, SimulationLinkDatum<Body>>(links)
                .distance((link) => (link.source as Body).r + (link.target as Body).r + 26)
                .strength(0.08),
        )
        // With names on, a bubble collides as the circle round its footprint's larger half-side, grown by its name; the final pass makes it exact.
        .force("collide", forceCollide<Body>((body) => (named ? Math.max(body.r + ITEM_NAME_GAP + ITEM_NAME_HEIGHT, ITEM_NAME_WIDTH / 2) : body.r) + BUBBLE_GAP / 2).iterations(3))
        .stop()
    simulation.tick(TICKS)

    // d3 settles near contact; this pass makes the gap exact and certain: push any two closer than r + r + gap apart, in a fixed order, until none is.
    // With names on, two footprints (bubble and name) closer than the gap are pushed apart along the axis they overlap least, half each.
    const separate = (a: Body, b: Body): boolean => {
        const dx = (b.x ?? 0) - (a.x ?? 0)
        const dy = (b.y ?? 0) - (a.y ?? 0)
        if (named) {
            const fa = footprint(a.r)
            const fb = footprint(b.r)
            const gap = BUBBLE_GAP + SLACK
            // How far b would move right, left, down or up to stand clear of a; any of them at zero means the two are already clear.
            const right = fa.r - fb.l + gap - dx
            const left = fb.r - fa.l + gap + dx
            const down = fa.b - fb.t + gap - dy
            const up = fb.b - fa.t + gap + dy
            if (right <= 0.01 || left <= 0.01 || down <= 0.01 || up <= 0.01) return false
            const across = Math.min(right, left)
            const along = Math.min(down, up)
            if (across <= along) {
                const push = (across / 2 + 0.02) * (right <= left ? 1 : -1)
                a.x = (a.x ?? 0) - push
                b.x = (b.x ?? 0) + push
            } else {
                const push = (along / 2 + 0.02) * (down <= up ? 1 : -1)
                a.y = (a.y ?? 0) - push
                b.y = (b.y ?? 0) + push
            }
            return true
        }
        const need = a.r + b.r + BUBBLE_GAP + SLACK
        const dist = Math.hypot(dx, dy)
        if (dist >= need - 0.01) return false
        const ux = dist === 0 ? 1 : dx / dist
        const uy = dist === 0 ? 0 : dy / dist
        const push = (need - dist) / 2 + 0.02
        a.x = (a.x ?? 0) - ux * push
        a.y = (a.y ?? 0) - uy * push
        b.x = (b.x ?? 0) + ux * push
        b.y = (b.y ?? 0) + uy * push
        return true
    }
    for (let pass = 0; pass < 600; pass += 1) {
        let moved = false
        for (let i = 0; i < bodies.length; i += 1)
            for (let j = i + 1; j < bodies.length; j += 1) {
                const a = bodies[i]
                const b = bodies[j]
                if (a === undefined || b === undefined) continue
                if (separate(a, b)) moved = true
            }
        if (!moved) break
    }
    // Each bubble's own name under it (names on), placed now so the cluster names below keep clear of it too.
    const itemNames = named ? bodies.map((body) => ({ id: body.id, box: nameBox(body.x ?? 0, body.y ?? 0, body.r) })) : []

    // The names: above the cluster's own bubbles, lifted until clear of every bubble, every bubble's own name and every name placed before.
    const placed: Box[] = itemNames.map((name) => name.box)
    const names: { id: string; box: Box; width: number }[] = []
    for (const cluster of live) {
        const own = members.get(cluster.id) ?? []
        const cx = own.reduce((sum, body) => sum + (body.x ?? 0), 0) / own.length
        const top = Math.min(...own.map((body) => (body.y ?? 0) - body.r))
        const width = labelWidth(cluster.name)
        const box: Box = { l: cx - width / 2, t: top - LABEL_GAP - LABEL_HEIGHT, r: cx + width / 2, b: top - LABEL_GAP }
        for (let step = 0; step < 300; step += 1) {
            const room = grown(box, LABEL_GAP + SLACK)
            if (!bodies.some((body) => circleMeets(body.x ?? 0, body.y ?? 0, body.r, room)) && !placed.some((other) => meets(room, other))) break
            box.t -= 6
            box.b -= 6
        }
        placed.push(box)
        names.push({ id: cluster.id, box, width })
    }

    const boxes = [...names.map((name) => name.box), ...itemNames.map((name) => name.box)]
    const left = Math.min(...bodies.map((body) => (body.x ?? 0) - body.r), ...boxes.map((box) => box.l))
    const top = Math.min(...bodies.map((body) => (body.y ?? 0) - body.r), ...boxes.map((box) => box.t))
    const right = Math.max(...bodies.map((body) => (body.x ?? 0) + body.r), ...boxes.map((box) => box.r))
    const bottom = Math.max(...bodies.map((body) => (body.y ?? 0) + body.r), ...boxes.map((box) => box.b))
    const dx = MAP_PADDING - left
    const dy = MAP_PADDING - top
    const round = (value: number): number => Math.round(value * 10) / 10
    return {
        bubbles: bodies.map((body) => ({ id: body.id, x: round((body.x ?? 0) + dx), y: round((body.y ?? 0) + dy), r: round(body.r) })),
        labels: names.map((name) => ({ id: name.id, x: round(name.box.l + dx), y: round(name.box.t + dy), width: name.width, height: LABEL_HEIGHT })),
        names: itemNames.map((name) => ({ id: name.id, x: round(name.box.l + dx), y: round(name.box.t + dy), width: ITEM_NAME_WIDTH, height: ITEM_NAME_HEIGHT })),
        regions: [],
        width: Math.ceil(right - left + 2 * MAP_PADDING),
        height: Math.ceil(bottom - top + 2 * MAP_PADDING),
    }
}

/** The padding of a cluster's region around its bubbles, and the gap kept between two regions. */
export const REGION_PADDING = 14
export const REGION_GAP = 12
/** The height of a region's head (the cluster's name line) and of its note line under it. */
export const REGION_NAME_HEIGHT = 20
export const REGION_NOTE_HEIGHT = 16
/** The inset of a region's head from its top-left corner. */
const REGION_HEAD_INSET = 8

/** The width of a region's note line: the words at the caption size, over-estimated so the real text never spills (it is cut with an ellipsis). */
const noteWidth = (note: string): number => Math.min(260, Math.ceil(note.length * 6.8 + 2 * REGION_HEAD_INSET))

/** Whether the map is laid out by place: any item carries one. */
export const isPlaced = (items: readonly KnowledgeItem[]): boolean => items.some((item) => item.place !== undefined)

interface PlacedBody extends SimulationNodeDatum {
    id: string
    cluster: string
    r: number
    tx: number
    ty: number
    cx: number
    cy: number
}

/**
 * Lays out the knowledge map by place (any item has a `place`, an embedding projected to two dimensions by the app): the places are scaled into a plane about
 * `max(520, sqrt(n) * 80)` units across (the aspect kept); an item with no place stands at the mean place of its cluster's placed items, and a cluster with
 * no placed item at all takes a free spot in a column beside the plane, in the order given. A seeded d3-force run pulls each bubble strongly to its place and
 * gently to its cluster's mean, no two bubbles touching (the exact separation pass of the force layout). Each cluster then becomes a REGION, the rounded box
 * around its bubbles padded by `REGION_PADDING`, with room at its top for its name (and its note); regions that overlap are moved apart whole, cluster by
 * cluster in a fixed order, until every two keep `REGION_GAP`. Each name stands inside its region's top-left. Pure: the same input gives the same plane.
 */
export const layoutPlaced = (clusters: readonly KnowledgeCluster[], items: readonly KnowledgeItem[], options: { readonly links?: readonly KnowledgeLink[] } = {}): KnowledgeLayout => {
    const most = items.reduce((max, item) => Math.max(max, item.weight), 0)
    const clusterIds = new Set(clusters.map((cluster) => cluster.id))
    const known = items.filter((item) => clusterIds.has(item.clusterId))
    const live = clusters.filter((cluster) => known.some((item) => item.clusterId === cluster.id))
    if (live.length === 0) return { bubbles: [], labels: [], names: [], regions: [], width: 0, height: 0 }

    // The plane: the bounding box of the given places, scaled so its longer side is `across` units.
    const placed = known.filter((item) => item.place !== undefined)
    const xs = placed.map((item) => item.place?.x ?? 0)
    const ys = placed.map((item) => item.place?.y ?? 0)
    const minX = xs.length === 0 ? 0 : Math.min(...xs)
    const minY = ys.length === 0 ? 0 : Math.min(...ys)
    const spanX = xs.length === 0 ? 0 : Math.max(...xs) - minX
    const spanY = ys.length === 0 ? 0 : Math.max(...ys) - minY
    const across = Math.max(520, Math.sqrt(known.length) * 80)
    const span = Math.max(spanX, spanY)
    const scale = span > 0 ? across / span : 1
    const scaled = (place: { readonly x: number; readonly y: number }): [number, number] => [(place.x - minX) * scale, (place.y - minY) * scale]
    const planeRight = spanX * scale
    const means = new Map<string, [number, number]>()
    for (const cluster of live) {
        const own = placed.filter((item) => item.clusterId === cluster.id).map((item) => scaled(item.place ?? { x: 0, y: 0 }))
        if (own.length > 0) means.set(cluster.id, [own.reduce((sum, [x]) => sum + x, 0) / own.length, own.reduce((sum, [, y]) => sum + y, 0) / own.length])
    }
    // A cluster with no placed item: a free spot in a column right of the plane, one under the other.
    let free = 0
    for (const cluster of live) {
        if (means.has(cluster.id)) continue
        means.set(cluster.id, [planeRight + 180, free * 180])
        free += 1
    }

    const bodies: PlacedBody[] = known.map((item, index) => {
        const [cx, cy] = means.get(item.clusterId) ?? [0, 0]
        const [tx, ty] = item.place === undefined ? [cx, cy] : scaled(item.place)
        const spread = 3 * Math.sqrt(index + 1)
        const angle = index * 2.399963229728653
        return { id: item.id, cluster: item.clusterId, r: radiusOf(item.weight, most), tx, ty, cx, cy, x: tx + Math.cos(angle) * spread, y: ty + Math.sin(angle) * spread }
    })
    const byId = new Map(bodies.map((body) => [body.id, body] as const))
    const links: SimulationLinkDatum<PlacedBody>[] = pullPairs(known, options.links ?? []).flatMap(([from, to]) => {
        const a = byId.get(from)
        const b = byId.get(to)
        return a === undefined || b === undefined ? [] : [{ source: a, target: b }]
    })
    forceSimulation(bodies)
        .randomSource(() => 0.5)
        .force("x", forceX<PlacedBody>((body) => body.tx).strength(0.5))
        .force("y", forceY<PlacedBody>((body) => body.ty).strength(0.5))
        .force("cx", forceX<PlacedBody>((body) => body.cx).strength(0.1))
        .force("cy", forceY<PlacedBody>((body) => body.cy).strength(0.1))
        .force("link", forceLink<PlacedBody, SimulationLinkDatum<PlacedBody>>(links).distance((link) => (link.source as PlacedBody).r + (link.target as PlacedBody).r + 20).strength(0.04))
        .force("collide", forceCollide<PlacedBody>((body) => body.r + BUBBLE_GAP / 2).iterations(3))
        .stop()
        .tick(TICKS)

    // The exact gap between bubbles, as the force layout makes it.
    for (let pass = 0; pass < 600; pass += 1) {
        let moved = false
        for (let i = 0; i < bodies.length; i += 1)
            for (let j = i + 1; j < bodies.length; j += 1) {
                const a = bodies[i]
                const b = bodies[j]
                if (a === undefined || b === undefined) continue
                const dx = (b.x ?? 0) - (a.x ?? 0)
                const dy = (b.y ?? 0) - (a.y ?? 0)
                const need = a.r + b.r + BUBBLE_GAP + SLACK
                const dist = Math.hypot(dx, dy)
                if (dist >= need - 0.01) continue
                const ux = dist === 0 ? 1 : dx / dist
                const uy = dist === 0 ? 0 : dy / dist
                const push = (need - dist) / 2 + 0.02
                a.x = (a.x ?? 0) - ux * push
                a.y = (a.y ?? 0) - uy * push
                b.x = (b.x ?? 0) + ux * push
                b.y = (b.y ?? 0) + uy * push
                moved = true
            }
        if (!moved) break
    }

    // The regions: each cluster's bubbles padded, with its head on top, at least as wide as its name and note.
    const headOf = (cluster: KnowledgeCluster): number => REGION_HEAD_INSET + REGION_NAME_HEIGHT + (cluster.note === undefined || cluster.note === "" ? 0 : REGION_NOTE_HEIGHT) + 4
    const regionOf = (cluster: KnowledgeCluster): Box => {
        const own = bodies.filter((body) => body.cluster === cluster.id)
        const box: Box = {
            l: Math.min(...own.map((body) => (body.x ?? 0) - body.r)) - REGION_PADDING,
            t: Math.min(...own.map((body) => (body.y ?? 0) - body.r)) - REGION_PADDING - headOf(cluster),
            r: Math.max(...own.map((body) => (body.x ?? 0) + body.r)) + REGION_PADDING,
            b: Math.max(...own.map((body) => (body.y ?? 0) + body.r)) + REGION_PADDING,
        }
        const wanted = Math.max(labelWidth(cluster.name), cluster.note === undefined ? 0 : noteWidth(cluster.note)) + REGION_HEAD_INSET
        const short = wanted - (box.r - box.l)
        return short > 0 ? { ...box, l: box.l - short / 2, r: box.r + short / 2 } : box
    }
    const shift = (cluster: string, dx: number, dy: number): void => {
        for (const body of bodies) {
            if (body.cluster !== cluster) continue
            body.x = (body.x ?? 0) + dx
            body.y = (body.y ?? 0) + dy
        }
    }
    for (let pass = 0; pass < 400; pass += 1) {
        let moved = false
        const boxes = live.map((cluster) => regionOf(cluster))
        for (let i = 0; i < live.length; i += 1)
            for (let j = i + 1; j < live.length; j += 1) {
                const a = boxes[i]
                const b = boxes[j]
                const ca = live[i]
                const cb = live[j]
                if (a === undefined || b === undefined || ca === undefined || cb === undefined) continue
                const room = grown(a, REGION_GAP / 2)
                if (!meets(room, grown(b, REGION_GAP / 2))) continue
                // How far b would move right, left, down or up to stand clear of a; the shorter axis wins, half each.
                const right = a.r + REGION_GAP - b.l
                const left = b.r + REGION_GAP - a.l
                const down = a.b + REGION_GAP - b.t
                const up = b.b + REGION_GAP - a.t
                const across = Math.min(right, left)
                const along = Math.min(down, up)
                if (across <= along) {
                    const push = (across / 2 + SLACK) * (right <= left ? 1 : -1)
                    shift(ca.id, -push, 0)
                    shift(cb.id, push, 0)
                } else {
                    const push = (along / 2 + SLACK) * (down <= up ? 1 : -1)
                    shift(ca.id, 0, -push)
                    shift(cb.id, 0, push)
                }
                moved = true
                boxes[i] = regionOf(ca)
                boxes[j] = regionOf(cb)
            }
        if (!moved) break
    }

    const regions = live.map((cluster) => ({ id: cluster.id, box: regionOf(cluster), head: headOf(cluster) }))
    const left = Math.min(...regions.map((region) => region.box.l))
    const top = Math.min(...regions.map((region) => region.box.t))
    const right = Math.max(...regions.map((region) => region.box.r))
    const bottom = Math.max(...regions.map((region) => region.box.b))
    const dx = MAP_PADDING - left
    const dy = MAP_PADDING - top
    const round = (value: number): number => Math.round(value * 10) / 10
    return {
        bubbles: bodies.map((body) => ({ id: body.id, x: round((body.x ?? 0) + dx), y: round((body.y ?? 0) + dy), r: round(body.r) })),
        labels: regions.map((region) => ({
            id: region.id,
            x: round(region.box.l + REGION_HEAD_INSET + dx),
            y: round(region.box.t + REGION_HEAD_INSET + dy),
            width: round(region.box.r - region.box.l - 2 * REGION_HEAD_INSET),
            height: region.head - REGION_HEAD_INSET - 4,
        })),
        names: [],
        regions: regions.map((region) => ({ id: region.id, x: round(region.box.l + dx), y: round(region.box.t + dy), width: round(region.box.r - region.box.l), height: round(region.box.b - region.box.t) })),
        width: Math.ceil(right - left + 2 * MAP_PADDING),
        height: Math.ceil(bottom - top + 2 * MAP_PADDING),
    }
}
