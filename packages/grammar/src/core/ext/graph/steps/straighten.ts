import { STEP_PILL } from "../stepCardSize.js"
import { hasTopChip, type StepSlotSlots } from "./slots.js"
import { portKey, type FlowLayout, type LinkEnds, type PortSide, type Route, type SizedNode } from "../layout.js"

/**
 * How far a step's status chip stands above its top edge (half its height: the chip is centred on the edge). A step that draws a chip gives it as its
 * `SizedNode.rise`, so a wire into its top ends on the chip's top and the arrow touches the chip, never the card under it.
 */
export const STEP_CHIP_RISE = STEP_PILL.height / 2

/**
 * The `SizedNode.rise` of a step: `STEP_CHIP_RISE` when its top slot draws a chip (the run status, or the editor's edit tag: `hasTopChip`), else 0. The
 * wire into the step's top always ends on the top of whichever chip is shown (owner 2026-12-18, rule 7).
 */
export const stepChipRise = (slots: StepSlotSlots | undefined): number => (hasTopChip(slots) ? STEP_CHIP_RISE : 0)

/** A box in the canvas frame. */
interface Rect {
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
}

type Point = readonly [number, number]

/** The clear room a wire keeps from a step it passes (not its own two ends). */
const CLEAR = 8
/** How far above the in-arrow's tip the branches of a trunk meet it. */
const TRUNK = 28
/** The gap a step moved to a new column keeps from the steps it passes. */
const COLUMN = 64
/** How near two x's count as one column (ELK rounds to whole pixels). */
const SNAP = 2

/** Does the axis-aligned segment a-b enter the inside of `rect` (its border does not count)? */
const crosses = (a: Point, b: Point, rect: Rect, pad: number): boolean => {
    const left = rect.x - pad
    const right = rect.x + rect.width + pad
    const top = rect.y - pad
    const bottom = rect.y + rect.height + pad
    const [x1, x2] = a[0] <= b[0] ? [a[0], b[0]] : [b[0], a[0]]
    const [y1, y2] = a[1] <= b[1] ? [a[1], b[1]] : [b[1], a[1]]
    return x1 < right && x2 > left && y1 < bottom && y2 > top
}

/** One way in or out of a step: the point on its border (canvas frame) and the side it faces. */
interface End {
    readonly at: Point
    readonly side: PortSide
}

/** A candidate route: its points, how it leaves its source and how it enters its target. */
interface Candidate {
    readonly points: readonly Point[]
    readonly out: PortSide
    readonly in: PortSide
}

/**
 * THE ONE-BEND WIRES of a step graph (owner 2026-12-07: "node chỉ có 4 hướng, đường nối thẳng hoặc gấp khúc 1 lần"). After ELK placed the steps, every
 * forward road is drawn again between the four ports of its two steps (the top, on the chip's top when the step has one; the bottom-mid; the left-mid;
 * the right-mid), as one straight run or one L:
 * - a road down one column is straight, bottom into top;
 * - a side road (an if's no, a wait's timeout: the port the app gave on the right) leaves sideways and bends once down into its target's top;
 * - a road from the bottom to a step in another column leaves the side facing it and bends down into the top, else drops from the bottom and bends into
 *   the target's side facing it;
 * - several roads into one step take its top, left and right (one each), else meet in one trunk: each bends once into the trunk a little above the step,
 *   and the trunk runs straight into its top with the one arrow (the others end `join`).
 * A route that would cross another step or a jump's room, or a port already taken, is not drawn that way: its target moves to a new column on the right when
 * that draws more roads (below), else the road keeps the route ELK gave it. A road in or
 * out of a container keeps ELK's route too. The words of a redrawn road lose ELK's place (`StepWire` puts them on the route itself). Pure.
 */
export const straightenSteps = (nodes: readonly SizedNode[], links: readonly LinkEnds[], layout: FlowLayout): FlowLayout => {
    const parents = new Map(nodes.map((node) => [node.id, node.parentId] as const))
    const containers = new Set(nodes.flatMap((node) => (node.parentId === undefined ? [] : [node.parentId])))
    const byId = new Map(nodes.map((node) => [node.id, node] as const))
    const rectOf = (id: string): Rect | undefined => {
        const box = layout.boxes[id]
        if (box === undefined) return undefined
        let x = 0
        let y = 0
        for (let at: string | undefined = id; at !== undefined; at = parents.get(at)) {
            x += layout.positions[at]?.x ?? 0
            y += layout.positions[at]?.y ?? 0
        }
        return { x, y, width: box.width, height: box.height }
    }
    const rects = new Map(nodes.flatMap((node) => (containers.has(node.id) ? [] : [[node.id, rectOf(node.id)] as const])).filter((entry): entry is readonly [string, Rect] => entry[1] !== undefined))
    const rooms: readonly Rect[] = Object.values(layout.asides ?? {})
    /** Is the route clear of every step but its own two, and of every jump room; and does it never run back into its own two? */
    /** The drawn part of a step (`SizedNode.body`, an end's ring), canvas frame: where a road meets its left or right side. Left out, its box. */
    const bodyOf = (id: string, rect: Rect): Rect => {
        const body = byId.get(id)?.body
        return body === undefined ? rect : { x: rect.x + body.x, y: rect.y + body.y, width: body.width, height: body.height }
    }
    const clear = (points: readonly Point[], source: string, target: string): boolean => {
        for (let index = 1; index < points.length; index++) {
            const a = points[index - 1]
            const b = points[index]
            if (a === undefined || b === undefined) return false
            // A road's own ends count by their drawn body (an end's ring), so a road may run into the ring across its caption's empty width.
            for (const [id, rect] of rects) if (crosses(a, b, id === source || id === target ? bodyOf(id, rect) : rect, id === source || id === target ? 0 : CLEAR)) return false
            for (const room of rooms) if (crosses(a, b, room, 0)) return false
        }
        return true
    }
    /** A step's way out by its port: the port's place (canvas frame) and side; with no port, its bottom-mid. */
    const exitOf = (link: LinkEnds, rect: Rect): End => {
        const port = link.sourcePort === undefined ? undefined : byId.get(link.source)?.ports?.find((item) => item.id === link.sourcePort)
        const at = port === undefined ? undefined : (layout.ports[portKey(link.source, port.id)] ?? port.at)
        if (port === undefined || at === undefined) return { at: [rect.x + rect.width / 2, rect.y + rect.height], side: "SOUTH" }
        return { at: [Math.round(rect.x + at.x), Math.round(rect.y + at.y)], side: port.side }
    }
    /** A step's top way in: its in-port's x (its top-mid when it gives none), on its chip's top. */
    const topOf = (link: LinkEnds, rect: Rect): Point => {
        const node = byId.get(link.target)
        const port = link.targetPort === undefined ? undefined : node?.ports?.find((item) => item.id === link.targetPort)
        const at = port === undefined ? undefined : (layout.ports[portKey(link.target, port.id)] ?? port.at)
        return [Math.round(rect.x + (at?.x ?? rect.width / 2)), Math.round(rect.y - (node?.rise ?? 0))]
    }
    const middle = (rect: Rect): number => Math.round(rect.y + rect.height / 2)
    /** The one-bend candidates of one road into one step, best first. */
    const candidates = (link: LinkEnds, sourceBox: Rect, targetBox: Rect): readonly Candidate[] => {
        const exit = exitOf(link, sourceBox)
        const source = bodyOf(link.source, sourceBox)
        const target = bodyOf(link.target, targetBox)
        const top = topOf(link, targetBox)
        const [x, y] = exit.at
        const dx = top[0] - x
        const found: Candidate[] = []
        if (exit.side === "SOUTH" && Math.abs(dx) <= SNAP && top[1] > y) found.push({ points: [[top[0], y], top], out: "SOUTH", in: "NORTH" })
        if (exit.side === "EAST" || exit.side === "WEST") {
            if ((exit.side === "EAST" ? dx > 0 : dx < 0) && top[1] > y) found.push({ points: [exit.at, [top[0], y], top], out: exit.side, in: "NORTH" })
            return found
        }
        if (exit.side !== "SOUTH" || Math.abs(dx) <= SNAP) return found
        const toward: PortSide = dx > 0 ? "EAST" : "WEST"
        const facing: PortSide = dx > 0 ? "WEST" : "EAST"
        // A step with one way out leaves by the side facing its target and bends down into the top; a step with several (a split or fork bar's ports, a
        // branch) drops from its own port and bends into the target's side.
        const side: Point = [toward === "EAST" ? source.x + source.width : source.x, middle(source)]
        const lone = (byId.get(link.source)?.ports ?? []).filter((port) => port.side === "SOUTH").length <= 1
        const sideways: Candidate = { points: [side, [top[0], side[1]], top], out: toward, in: "NORTH" }
        const ahead = middle(target)
        const drop: Candidate = { points: [exit.at, [x, ahead], [facing === "WEST" ? target.x : target.x + target.width, ahead]], out: "SOUTH", in: facing }
        if (top[1] > side[1]) found.push(...(lone ? [sideways] : []))
        if (ahead > y) found.push(drop)
        if (top[1] > side[1] && !lone) found.push(sideways)
        return found
    }
    const named = links.map((link, index) => ({ id: link.id ?? `e${String(index)}`, link }))
    // The roads by the step and in-port they enter, in the model's order.
    const groups = new Map<string, { id: string; link: LinkEnds }[]>()
    for (const item of named) {
        const { link } = item
        if (link.source === link.target || containers.has(link.source) || containers.has(link.target) || layout.routes[item.id] === undefined) continue
        const key = `${link.target}\u0000${link.targetPort ?? ""}`
        groups.set(key, [...(groups.get(key) ?? []), item])
    }
    /** One drawing of every road with the steps where `rects` has them: the routes, and the roads drawn again (the others keep ELK's route). */
    const route = (): { readonly routes: Record<string, Route>; readonly done: ReadonlySet<string> } => {
    const routes: Record<string, Route> = { ...layout.routes }
    /** The side ports a redrawn road has taken: `<node>:<side>`. A step's bottom may send several roads and its top take several; a left or right port takes one. */
    const taken = new Set<string>()
    // A side port is one road's, in or out: a road out of a step's left never runs on the line of a road into it there.
    const free = (source: string, target: string, candidate: Candidate): boolean =>
        (candidate.out === "SOUTH" || !taken.has(`${source}:${candidate.out}`)) && (candidate.in === "NORTH" || !taken.has(`${target}:${candidate.in}`))
    const take = (source: string, target: string, candidate: Candidate): void => {
        if (candidate.out !== "SOUTH") taken.add(`${source}:${candidate.out}`)
        if (candidate.in !== "NORTH") taken.add(`${target}:${candidate.in}`)
    }
    /** The roads drawn again here (their in-arrow already on the chip's top). */
    const done = new Set<string>()
    const redraw = (id: string, points: readonly Point[], end?: Route["end"]): void => {
        // A point on the straight line of its two neighbours is no bend: it leaves, so a route has at most one bend to draw.
        const round = points.map(([x, y]) => [Math.round(x), Math.round(y)] as const)
        const kept = round.filter((point, index) => {
            const before = round[index - 1]
            const after = round[index + 1]
            if (before === undefined || after === undefined) return true
            return !((before[0] === point[0] && point[0] === after[0]) || (before[1] === point[1] && point[1] === after[1]))
        })
        routes[id] = { points: kept, ...(end === undefined ? {} : { end }) }
    }
    for (const group of groups.values()) {
        const first = group[0]
        if (first === undefined) continue
        const target = rects.get(first.link.target)
        if (target === undefined) continue
        const ends = group.map(({ id, link }) => ({ id, link, source: rects.get(link.source) }))
        if (ends.some((end) => end.source === undefined)) continue
        // One road, or a few that each find a free port of their own (top, left, right).
        const picked = new Map<string, Candidate>()
        let topTaken = false
        for (const { id, link, source } of ends) {
            if (source === undefined) break
            const pick = candidates(link, source, target).find(
                (candidate) => (candidate.in !== "NORTH" || !topTaken || group.length === 1) && free(link.source, link.target, candidate) && clear(candidate.points, link.source, link.target),
            )
            if (pick === undefined) break
            picked.set(id, pick)
            if (pick.in === "NORTH") topTaken = true
            take(link.source, link.target, pick)
        }
        if (picked.size === group.length) {
            for (const [id, pick] of picked) {
                redraw(id, pick.points)
                done.add(id)
            }
            continue
        }
        // Undo what this group took; a lone road keeps ELK's route, several try one trunk into the top.
        for (const [id, pick] of picked) {
            const link = group.find((item) => item.id === id)?.link
            if (link === undefined) continue
            if (pick.out !== "SOUTH") taken.delete(`${link.source}:${pick.out}`)
            if (pick.in !== "NORTH") taken.delete(`${link.target}:${pick.in}`)
        }
        if (group.length === 1) continue
        const top = topOf(first.link, target)
        const meet = top[1] - TRUNK
        const branches = ends.map(({ id, link, source }) => {
            if (source === undefined) return undefined
            const exit = exitOf(link, source)
            const [x, y] = exit.at
            if (y >= meet) return undefined
            if (exit.side === "SOUTH") return { id, link, out: "SOUTH" as PortSide, points: Math.abs(x - top[0]) <= SNAP ? ([[top[0], y], [top[0], meet]] as Point[]) : ([exit.at, [x, meet], [top[0], meet]] as Point[]) }
            if ((exit.side === "EAST" && top[0] > x) || (exit.side === "WEST" && top[0] < x)) return { id, link, out: exit.side, points: [exit.at, [top[0], y], [top[0], meet]] as Point[] }
            return undefined
        })
        if (branches.some((branch) => branch === undefined || !clear(branch.points, branch.link.source, branch.link.target) || !free(branch.link.source, branch.link.target, { points: branch.points, out: branch.out, in: "NORTH" }))) {
            // No one-bend drawing for this step: its roads keep ELK's trunk.
            continue
        }
        // The trunk is carried by the road straight above it when there is one, else by the first: it runs on from the meeting point into the top.
        const carrier = branches.find((branch) => branch !== undefined && branch.points.length === 2) ?? branches[0]
        for (const branch of branches) {
            if (branch === undefined) continue
            if (branch.out !== "SOUTH") take(branch.link.source, branch.link.target, { points: branch.points, out: branch.out, in: "NORTH" })
            if (branch === carrier) redraw(branch.id, branch.points.length === 2 && branch.points[0] !== undefined ? [branch.points[0], top] : [...branch.points, top])
            else redraw(branch.id, branch.points, "join")
            done.add(branch.id)
        }
    }
    return { routes, done }
    }
    // A road with no one-bend drawing moves its target to a new column (owner 2026-12-07: "nếu L cắt qua node thì dời node đó sang cột mới"): right of every
    // step and jump room across the rows from the highest of its sources down to its own bottom. The move stands only when it leaves fewer roads undrawn and
    // every road in or out of the moved step drawn (an ELK route of the old place would no longer meet it). A step in a container or with jumps beside it
    // keeps its place.
    const grouped = new Set([...groups.values()].flat().map((item) => item.id))
    const undrawn = (done: ReadonlySet<string>): number => [...grouped].filter((id) => !done.has(id)).length
    let laid = route()
    const tried = new Set<string>()
    const moved = new Set<string>()
    for (;;) {
        const target = named.find(({ id, link }) => grouped.has(id) && !laid.done.has(id) && !tried.has(link.target) && parents.get(link.target) === undefined && layout.asides?.[link.target] === undefined)?.link.target
        if (target === undefined) break
        tried.add(target)
        const before = rects.get(target)
        if (before === undefined) continue
        const sources = named.flatMap(({ link }) => (link.target === target ? [rects.get(link.source)] : [])).filter((rect): rect is Rect => rect !== undefined)
        const high = Math.min(before.y, ...sources.map((rect) => rect.y))
        const low = before.y + before.height
        const across = [...[...rects].filter(([id]) => id !== target).map(([, rect]) => rect), ...rooms].filter((rect) => rect.y < low && rect.y + rect.height > high)
        const right = Math.max(...across.map((rect) => rect.x + rect.width), ...sources.map((rect) => rect.x + rect.width))
        rects.set(target, { ...before, x: Math.round(right + COLUMN) })
        const next = route()
        const touching = named.filter(({ id, link }) => grouped.has(id) && (link.source === target || link.target === target))
        if (undrawn(next.done) < undrawn(laid.done) && touching.every(({ id }) => next.done.has(id))) {
            laid = next
            moved.add(target)
        } else rects.set(target, before)
    }
    const { routes, done } = laid
    // A road that keeps ELK's route and runs down into a step's top ends on the chip's top too.
    for (const { id, link } of named) {
        const route = routes[id]
        const rise = byId.get(link.target)?.rise ?? 0
        const rect = rects.get(link.target)
        if (done.has(id) || route === undefined || route.end === "join" || rise === 0 || rect === undefined) continue
        const last = route.points.at(-1)
        const before = route.points.at(-2)
        if (last === undefined || before === undefined || last[1] !== Math.round(rect.y) || before[0] !== last[0] || before[1] >= last[1]) continue
        routes[id] = { ...route, points: [...route.points.slice(0, -1), [last[0], last[1] - rise] as const] }
    }
    // A road that keeps ELK's route and runs sideways into a step with a narrower body (an end's ring) runs on to the body's side: ELK ends it on the
    // box's edge, out in the caption's empty width.
    for (const { id, link } of named) {
        const route = routes[id]
        const rect = rects.get(link.target)
        if (done.has(id) || route === undefined || route.end === "join" || rect === undefined || byId.get(link.target)?.body === undefined) continue
        const body = bodyOf(link.target, rect)
        const last = route.points.at(-1)
        const before = route.points.at(-2)
        if (last === undefined || before === undefined || before[1] !== last[1] || last[1] < body.y || last[1] > body.y + body.height) continue
        const edge = before[0] < last[0] ? body.x : before[0] > last[0] ? body.x + body.width : undefined
        if (edge === undefined) continue
        routes[id] = { ...route, points: [...route.points.slice(0, -1), [Math.round(edge), last[1]] as const] }
    }
    const positions = { ...layout.positions }
    for (const id of moved) {
        const rect = rects.get(id)
        if (rect !== undefined) positions[id] = { x: rect.x, y: rect.y }
    }
    return { ...layout, positions, routes }
}
