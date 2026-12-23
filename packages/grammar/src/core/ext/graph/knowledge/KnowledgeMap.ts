"use client"

import { createElement as h, useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactElement } from "react"
import { InlineStatus, Skeleton as Bone, Text, type MarkState } from "../../../index.js"
import { InlineStatusGlyph } from "../../../statusMark.js"
import { AnchoredTooltip } from "../../../branch/Tooltip/index.js"
import { READABLE_ZOOM } from "../diagram/open.js"
import { useLayoutDirection } from "../shared/phone.js"
import { arrowPath } from "../shared/StepEdge.js"
import { openView as openAt } from "../shared/view.js"
import { ZoomButtons } from "../shared/zoom.js"
import { GROUP_TONES, groupToneAt, type GroupTone } from "../../../groupTones.js"
import type { GraphTone } from "../types.js"
import { headKey, isPlaced, layoutKnowledge, layoutPlaced, lineHeads, linePairs, MAP_PADDING, type KnowledgeLayout } from "./layout.js"
import type { KnowledgeCluster, KnowledgeItem, KnowledgeMapProps, KnowledgeState } from "./types.js"

/** The tones the clusters take in turn when the app names none: the group tones, never a state's. A cluster past them is muted. */
export const CLUSTER_TONES: readonly GroupTone[] = GROUP_TONES

/** The core mark state of an item's state (the core's status map draws its glyph) and its tone: ready done, pending running (the info soft tone, owner 2026-11-30), stale not run, error error. */
export const STATE_GLYPH: Readonly<Record<KnowledgeState, { readonly state: MarkState; readonly tone: GraphTone }>> = {
    ready: { state: "done", tone: "success" },
    pending: { state: "running", tone: "info" },
    stale: { state: "notRun", tone: "muted" },
    error: { state: "error", tone: "danger" },
}

/**
 * How far a line stops short of a bubble's rim where a directed link's arrowhead stands: the graphs' open V is drawn with its point on the rim (the
 * stylesheet steps it back by half its stroke), and the line runs on into the V, as an edge of the flow graphs does (the routing law, rule 5).
 */
const HEAD_INSET = 0.75

/** The open V of a directed link, its point at `(x, y)` on the target's rim, turned to point along `(ux, uy)`. */
const Head = ({ x, y, ux, uy, active }: { readonly x: number; readonly y: number; readonly ux: number; readonly uy: number; readonly active: boolean }): ReactElement =>
    h("g", { transform: `translate(${String(x)} ${String(y)}) rotate(${String((Math.atan2(uy, ux) * 180) / Math.PI)})` }, h("path", { className: "starci-knowledge-head", "data-active": active ? "true" : undefined, d: arrowPath("open") }))

/** The side of a kind's mark against the ground its bubble keeps (2r): a document's rounded square and a fact's dot are drawn smaller than the circle. */
const MARK_SIDE: Readonly<Partial<Record<KnowledgeItem["kind"], number>>> = { document: 0.86, fact: 0.62, question: 0.9 }

const MIN_ZOOM = 0.3
const MAX_ZOOM = 3
const STEP = 1.25
/** Two taps this close in time (ms) and place (px) zoom in. */
const DOUBLE_TAP_MS = 320
const DOUBLE_TAP_PX = 30

interface View {
    readonly k: number
    readonly x: number
    readonly y: number
}

interface Size {
    readonly width: number
    readonly height: number
}

interface Point {
    readonly x: number
    readonly y: number
}

/** The room kept above a map taller than its canvas, so its first names stand in view below the zoom toolbar. */
const OPEN_TOP = 12

/** The columns of the cluster grid on a phone (under the graphs' phone width): the map is laid out top-down, two clusters across, so its names stay readable. */
const PHONE_COLUMNS = 2

/**
 * The view a map opens in, on every screen alike: the whole map fitted (at 100% or less) in the middle of the canvas (`openView`), never under the diagrams'
 * readable floor (`READABLE_ZOOM`): a map that needs less opens at the floor from its top, centred across when it fits the width, and the reader pans on.
 */
const openView = (layout: KnowledgeLayout, size: Size, focusId: string | undefined): View => {
    const room = { width: size.width - 2 * OPEN_TOP, height: size.height - 2 * OPEN_TOP }
    const fit = Math.min(room.width / Math.max(1, layout.width), room.height / Math.max(1, layout.height))
    if (fit < READABLE_ZOOM) {
        const k = READABLE_ZOOM
        const wide = layout.width * k
        return { k, x: wide <= room.width ? OPEN_TOP + (room.width - wide) / 2 : OPEN_TOP, y: OPEN_TOP }
    }
    const heaviest = layout.bubbles.reduce<KnowledgeLayout["bubbles"][number] | undefined>((best, bubble) => (best === undefined || bubble.r > best.r ? bubble : best), undefined)
    const bubble = layout.bubbles.find((each) => each.id === focusId) ?? heaviest
    const focus = bubble === undefined ? undefined : { x: bubble.x - bubble.r, y: bubble.y - bubble.r, width: bubble.r * 2, height: bubble.r * 2 }
    const view = openAt(size, { x: 0, y: 0, width: layout.width, height: layout.height }, focus, { top: OPEN_TOP, right: OPEN_TOP, bottom: OPEN_TOP, left: OPEN_TOP })
    return { k: view.zoom, x: view.x, y: view.y }
}

/**
 * The first view on a phone: the whole map in the canvas. Its width is fitted on what is drawn (the layout's own empty margin may hang outside), never under
 * the readable floor, and the canvas is given the height that zoom needs (`height`), so no part of the map is cut at the foot and every name stays readable.
 */
export const phoneView = (layout: KnowledgeLayout, size: Size): { readonly view: View; readonly height: number } => {
    const width = Math.max(1, layout.width - 2 * MAP_PADDING)
    const k = Math.max(READABLE_ZOOM, Math.min(1, (size.width - 2 * OPEN_TOP) / width))
    const height = Math.ceil((layout.height - 2 * MAP_PADDING) * k + 2 * OPEN_TOP)
    const x = width * k <= size.width - 2 * OPEN_TOP ? (size.width - layout.width * k) / 2 : OPEN_TOP - MAP_PADDING * k
    const y = (Math.max(size.height, height) - layout.height * k) / 2
    return { view: { k, x, y }, height }
}

/** The view that shows the whole map, centred in the canvas; never enlarged beyond 1.25 so a sparse map stays small. */
const fitView = (layout: KnowledgeLayout, size: Size): View => {
    const k = Math.min(1.25, Math.max(MIN_ZOOM, Math.min(size.width / layout.width, size.height / layout.height)))
    return { k, x: (size.width - layout.width * k) / 2, y: (size.height - layout.height * k) / 2 }
}

const clamp = (k: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k))

/** `view` zoomed by `factor` about the canvas point `at`, which stays where it is. */
const zoomAbout = (view: View, factor: number, at: Point): View => {
    const k = clamp(view.k * factor)
    return { k, x: at.x - ((at.x - view.x) / view.k) * k, y: at.y - ((at.y - view.y) / view.k) * k }
}

/**
 * The view that brings one cluster into the canvas: its region in the placed layout, else the box round its bubbles and its name, fitted with the open
 * margin, at most 100% and never under the readable floor; centred on it either way.
 */
const clusterView = (layout: KnowledgeLayout, size: Size, clusterId: string, items: readonly KnowledgeItem[]): View | undefined => {
    const region = layout.regions.find((one) => one.id === clusterId)
    const own = new Set(items.filter((item) => item.clusterId === clusterId).map((item) => item.id))
    const bubbles = layout.bubbles.filter((bubble) => own.has(bubble.id))
    const label = layout.labels.find((one) => one.id === clusterId)
    const box =
        region !== undefined
            ? { l: region.x, t: region.y, r: region.x + region.width, b: region.y + region.height }
            : bubbles.length === 0
              ? undefined
              : {
                    l: Math.min(...bubbles.map((bubble) => bubble.x - bubble.r), label?.x ?? Number.POSITIVE_INFINITY),
                    t: Math.min(...bubbles.map((bubble) => bubble.y - bubble.r), label?.y ?? Number.POSITIVE_INFINITY),
                    r: Math.max(...bubbles.map((bubble) => bubble.x + bubble.r), label === undefined ? Number.NEGATIVE_INFINITY : label.x + label.width),
                    b: Math.max(...bubbles.map((bubble) => bubble.y + bubble.r)),
                }
    if (box === undefined) return undefined
    const width = Math.max(1, box.r - box.l)
    const height = Math.max(1, box.b - box.t)
    const k = clamp(Math.max(READABLE_ZOOM, Math.min(1, (size.width - 2 * OPEN_TOP) / width, (size.height - 2 * OPEN_TOP) / height)))
    return { k, x: size.width / 2 - (box.l + width / 2) * k, y: size.height / 2 - (box.t + height / 2) * k }
}

const toneOf = (clusters: readonly KnowledgeCluster[]): Map<string, GraphTone | GroupTone> => new Map(clusters.map((cluster, index) => [cluster.id, cluster.tone ?? groupToneAt(index)] as const))

interface Words {
    readonly kindLabels: KnowledgeMapProps["kindLabels"]
    readonly stateLabels: KnowledgeMapProps["stateLabels"]
    readonly weightLabel: KnowledgeMapProps["weightLabel"]
}

/** The words of one bubble, all from the app: "name, kind, state, weight". */
const describe = (item: KnowledgeItem, words: Words): string =>
    [item.name, words.kindLabels?.[item.kind], item.state === undefined ? undefined : words.stateLabels?.[item.state], words.weightLabel?.(item.weight)].filter((part): part is string => part !== undefined && part !== "").join(", ")

/** A bubble's state: the core's inline status glyph, in its state's tone. */
const Glyph = ({ state }: { readonly state: KnowledgeState }): ReactElement => h("span", { className: "starci-knowledge-glyph", "data-tone": STATE_GLYPH[state].tone, "aria-hidden": true }, h(InlineStatusGlyph, { state: STATE_GLYPH[state].state }))

/** The shared zoom of every graph mode (Grammar's 40px IconButtons), at the canvas's bottom left. */
const Zoom = ({ labels, onIn, onOut, onFit }: { readonly labels: KnowledgeMapProps["zoomLabels"]; readonly onIn: () => void; readonly onOut: () => void; readonly onFit: () => void }): ReactElement =>
    h("div", { className: "starci-knowledge-zoom" }, h(ZoomButtons, { words: { zoomIn: labels.zoomIn, zoomOut: labels.zoomOut, fit: labels.fit }, onZoomIn: onIn, onZoomOut: onOut, onFit }))

/** The legend's directed-link swatch: as long as the plain line swatch (1.75rem) and tall enough for the arrowhead's 10px. */
const LEGEND_LINE = 28
const LEGEND_HEIGHT = 12

const Legend = ({ items }: { readonly items: NonNullable<KnowledgeMapProps["legend"]> }): ReactElement =>
    h(
        "ul",
        { className: "starci-graph-legend starci-type-caption starci-knowledge-legend" },
        items.map((item, index) =>
            h(
                "li",
                { key: index, className: "starci-graph-legend-item" },
                // A state row is the core's InlineStatus; a line, a line with its arrowhead or a kind swatch stands before a caption.
                item.state !== undefined
                    ? h(InlineStatus, { state: STATE_GLYPH[item.state].state, label: item.label })
                    : [
                          item.directed === true
                              ? h(
                                    "svg",
                                    { key: "swatch", className: "starci-knowledge-legend-arrow", width: LEGEND_LINE, height: LEGEND_HEIGHT, viewBox: `0 0 ${String(LEGEND_LINE)} ${String(LEGEND_HEIGHT)}`, "aria-hidden": true },
                                    h("line", { className: "starci-knowledge-line", x1: 0, y1: LEGEND_HEIGHT / 2, x2: LEGEND_LINE - HEAD_INSET, y2: LEGEND_HEIGHT / 2 }),
                                    h(Head, { x: LEGEND_LINE, y: LEGEND_HEIGHT / 2, ux: 1, uy: 0, active: false }),
                                )
                              : item.source === true
                                ? h("span", { key: "swatch", className: "starci-knowledge-legend-line", "aria-hidden": true })
                                : h("span", { key: "swatch", className: "starci-knowledge-swatch", "data-kind": item.kind ?? "document", "aria-hidden": true }),
                          h(Text, { key: "label", role: "caption" }, item.label),
                      ],
            ),
        ),
    )

/** Bones in the shape of bubbles, as percentages of the canvas: three clumps. */
const SKELETON: readonly (readonly [number, number, number])[] = [
    [22, 30, 56],
    [30, 44, 28],
    [16, 46, 24],
    [26, 58, 36],
    [52, 20, 44],
    [60, 34, 24],
    [46, 36, 28],
    [56, 48, 32],
    [74, 58, 52],
    [68, 72, 26],
    [82, 74, 30],
    [84, 46, 22],
]

const MapSkeleton = (): ReactElement =>
    h(
        "div",
        { className: "starci-knowledge-skeleton", "aria-hidden": true },
        // The core's Skeleton, a round box the size of each bubble.
        SKELETON.map(([x, y, size], index) => h("span", { key: index, className: "starci-knowledge-bone", style: { left: `${String(x)}%`, top: `${String(y)}%` } }, h(Bone, { shape: "box", radius: "full", width: `${String(size)}px`, height: `${String(size)}px` }))),
    )

interface Gesture {
    /** The fingers (or the mouse) down now, by pointer id. */
    readonly down: Map<number, Point>
    /** The pinch: the distance between two fingers at the last move. */
    pinch: number | null
    moved: boolean
    /** The last tap, for a double tap. */
    tap: { at: number; x: number; y: number } | null
}

interface MapProps extends KnowledgeMapProps {
    readonly layout: KnowledgeLayout
    readonly tones: ReadonlyMap<string, GraphTone | GroupTone>
    /** A phone screen: the canvas takes the height the whole map needs, where its host lets the panel grow (no fixed height round it). */
    readonly phone: boolean
}

const MapView = (props: MapProps): ReactElement => {
    const { layout, tones, clusters, items, onOpen, onOpenCluster, zoomLabels } = props
    const placedMode = layout.regions.length > 0
    const canvas = useRef<HTMLDivElement>(null)
    const [size, setSize] = useState<Size | undefined>(undefined)
    const [view, setView] = useState<View | undefined>(undefined)
    const [hover, setHover] = useState<string | null>(null)
    // The bubble a finger tapped once (`linesOn: "focus"`): it stays focused, its lines drawn and its card shown, until a second tap opens it or a tap
    // elsewhere lets it go.
    const [tapped, setTapped] = useState<string | null>(null)
    // The kind of pointer that pressed last ("mouse", "touch", "pen"), read by the click it ends and then cleared, so Enter or Space reads none.
    const pointer = useRef<string | null>(null)
    const gesture = useRef<Gesture>({ down: new Map(), pinch: null, moved: false, tap: null })
    const suppress = useRef(false)
    const tipId = useId()
    const opened = useRef<KnowledgeLayout | null>(null)
    // On a phone, the canvas height the whole map needs, and the view it opened in: while that view stands, a vertical swipe on the canvas scrolls the page.
    const [tall, setTall] = useState<number | undefined>(undefined)
    const firstView = useRef<View | undefined>(undefined)
    const unroomed = useRef<Size | undefined>(undefined)
    const words: Words = { kindLabels: props.kindLabels, stateLabels: props.stateLabels, weightLabel: props.weightLabel }

    useLayoutEffect(() => {
        const element = canvas.current
        if (element === null) return undefined
        const read = (): void => {
            const next = { width: element.clientWidth, height: element.clientHeight }
            setSize((now) => (now?.width === next.width && now.height === next.height ? now : next))
        }
        read()
        const observer = new ResizeObserver(read)
        observer.observe(element)
        return () => {
            observer.disconnect()
        }
    }, [])
    // The map opens at 100% when its first size is known, and again when the layout changes; the canvas changing size afterwards leaves the view alone.
    useLayoutEffect(() => {
        if (size === undefined || size.width === 0 || opened.current === layout) return
        opened.current = layout
        const onPhone = props.phone ? phoneView(layout, size) : undefined
        const first = onPhone?.view ?? openView(layout, size, props.focusId)
        firstView.current = first
        setTall(onPhone?.height)
        setView(first)
        unroomed.current = size
    }, [layout, size, props.focusId, props.phone])
    // A host that fixes the panel's height cannot give the canvas more: rather than push the legend out of the panel, the map opens as in any other canvas.
    useLayoutEffect(() => {
        const panel = canvas.current?.closest<HTMLElement>(".starci-graph")
        const given = unroomed.current
        if (tall === undefined || panel === null || panel === undefined || given === undefined) return
        if (panel.scrollHeight <= panel.clientHeight + 1) return
        setTall(undefined)
        setView(openView(layout, given, props.focusId))
    }, [tall, layout, props.focusId])
    // A cluster picked beside the map comes into view each time the pick changes (and once the canvas has a size); the reader's pans after it stay.
    const focusedCluster = useRef<string | undefined>(undefined)
    const focusClusterId = props.focusClusterId
    useLayoutEffect(() => {
        if (size === undefined || size.width === 0 || focusClusterId === focusedCluster.current) return
        focusedCluster.current = focusClusterId
        if (focusClusterId === undefined) return
        const next = clusterView(layout, size, focusClusterId, items)
        if (next !== undefined) setView(next)
    }, [focusClusterId, layout, size, items])

    const middle = useCallback((): Point => ({ x: (size?.width ?? 0) / 2, y: (size?.height ?? 0) / 2 }), [size])
    const zoomBy = useCallback(
        (factor: number): void => {
            setView((now) => (now === undefined ? now : zoomAbout(now, factor, middle())))
        },
        [middle],
    )

    const byId = new Map(items.map((item) => [item.id, item] as const))
    const lines = linePairs(items, props.links ?? [])
    const heads = lineHeads(props.links ?? [])
    const at = new Map(layout.bubbles.map((bubble) => [bubble.id, bubble] as const))
    // Only the focused bubble's lines are drawn (`linesOn: "focus"`); at rest none are.
    const focusMode = props.linesOn === "focus"
    // The bubble the reader is on: pointed at or focused, else the one a finger tapped.
    const active = hover ?? tapped
    const hovered = active === null ? undefined : byId.get(active)
    const hoveredSource = hovered?.sourceId === undefined ? undefined : byId.get(hovered.sourceId)
    // The bubbles on the active bubble's lines (it included): in focus mode every other bubble, and its name, is dimmed.
    const onPath = new Set<string>(active === null ? [] : [active, ...lines.flatMap(([fromId, toId]) => (fromId === active ? [toId] : toId === active ? [fromId] : []))])
    const dim = (id: string): boolean => focusMode && active !== null && !onPath.has(id)

    const onDown = (event: PointerEvent<HTMLDivElement>): void => {
        if (event.pointerType === "mouse" && event.button !== 0) return
        const g = gesture.current
        pointer.current = event.pointerType
        g.down.set(event.pointerId, { x: event.clientX, y: event.clientY })
        if (g.down.size === 1) g.moved = false
        if (g.down.size === 2) {
            const [a, b] = [...g.down.values()]
            g.pinch = a === undefined || b === undefined ? null : Math.hypot(a.x - b.x, a.y - b.y)
            g.moved = true
        }
    }
    const onMove = (event: PointerEvent<HTMLDivElement>): void => {
        const g = gesture.current
        const last = g.down.get(event.pointerId)
        if (last === undefined || view === undefined) return
        const now = { x: event.clientX, y: event.clientY }
        if (g.down.size === 2) {
            // Pinch: the distance of the two fingers sets the zoom, the middle between them carries the pan.
            const [c, d] = [...g.down.values()]
            g.down.set(event.pointerId, now)
            const [a, b] = [...g.down.values()]
            if (a === undefined || b === undefined || c === undefined || d === undefined || g.pinch === null) return
            const distance = Math.hypot(a.x - b.x, a.y - b.y)
            const box = event.currentTarget.getBoundingClientRect()
            const centre = { x: (a.x + b.x) / 2 - box.left, y: (a.y + b.y) / 2 - box.top }
            const shift = { x: (a.x + b.x) / 2 - (c.x + d.x) / 2, y: (a.y + b.y) / 2 - (c.y + d.y) / 2 }
            const zoomed = zoomAbout(view, distance / g.pinch, centre)
            g.pinch = distance
            setView({ ...zoomed, x: zoomed.x + shift.x, y: zoomed.y + shift.y })
            return
        }
        const dx = now.x - last.x
        const dy = now.y - last.y
        if (!g.moved && Math.hypot(dx, dy) < 4) return
        if (!g.moved) event.currentTarget.setPointerCapture(event.pointerId)
        g.moved = true
        g.down.set(event.pointerId, now)
        setView({ ...view, x: view.x + dx, y: view.y + dy })
    }
    const onUp = (event: PointerEvent<HTMLDivElement>): void => {
        const g = gesture.current
        const alone = g.down.size === 1
        g.down.delete(event.pointerId)
        g.pinch = null
        if (g.moved) {
            // The click that ends a pan or a pinch opens nothing.
            suppress.current = true
            if (g.down.size === 0) g.moved = false
            return
        }
        if (!alone || event.type === "pointercancel") return
        // A tap on the empty canvas lets the tapped bubble go.
        if ((event.target as Element).closest(".starci-knowledge-bubble") === null) setTapped(null)
        const box = event.currentTarget.getBoundingClientRect()
        const point = { x: event.clientX - box.left, y: event.clientY - box.top }
        const before = g.tap
        if (before !== null && event.timeStamp - before.at < DOUBLE_TAP_MS && Math.hypot(point.x - before.x, point.y - before.y) < DOUBLE_TAP_PX) {
            g.tap = null
            // A double tap on empty canvas zooms in there; on a bubble it only opens it.
            if ((event.target as Element).closest(".starci-knowledge-bubble") === null) setView((now) => (now === undefined ? now : zoomAbout(now, 2, point)))
        } else g.tap = { at: event.timeStamp, x: point.x, y: point.y }
    }
    /**
     * A click on a bubble (or Enter or Space on it). The click that ends a pan or a pinch does nothing. In focus mode a finger's first tap only focuses the
     * bubble (its lines and its card) and a second tap on it opens it; a mouse, which focused it by pointing, and the keyboard open it at once. A disabled
     * bubble can be focused but never opens.
     */
    const press = (id: string, off: boolean): void => {
        const touch = pointer.current !== null && pointer.current !== "mouse"
        pointer.current = null
        if (suppress.current) {
            suppress.current = false
            return
        }
        if (focusMode && touch && tapped !== id) {
            setTapped(id)
            return
        }
        if (!off) onOpen?.(id)
    }
    /** A press on a cluster's name or region: the click that ends a pan or a pinch does nothing. */
    const pressCluster = (id: string): void => {
        pointer.current = null
        if (suppress.current) {
            suppress.current = false
            return
        }
        onOpenCluster?.(id)
    }
    const clusterOf = (id: string): KnowledgeCluster | undefined => clusters.find((candidate) => candidate.id === id)
    /** A cluster's accessible words: its name, then its note. */
    const clusterWords = (cluster: KnowledgeCluster | undefined): string => [cluster?.name, cluster?.note].filter((part): part is string => part !== undefined && part !== "").join(", ")

    return h(
        "div",
        { className: "starci-knowledge-body" },
        h(Zoom, {
            labels: zoomLabels,
            onIn: () => {
                zoomBy(STEP)
            },
            onOut: () => {
                zoomBy(1 / STEP)
            },
            onFit: () => {
                if (size !== undefined) setView(fitView(layout, size))
            },
        }),
        h(
            "div",
            { className: "starci-knowledge-canvas", ref: canvas, style: tall === undefined ? undefined : { minBlockSize: tall }, "data-page-scroll": tall !== undefined && view === firstView.current ? "true" : undefined, onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onUp },
            view === undefined
                ? null
                : h(
                      "div",
                      { className: "starci-knowledge-stage", style: { inlineSize: layout.width, blockSize: layout.height, transform: `translate(${String(view.x)}px, ${String(view.y)}px) scale(${String(view.k)})` } },
                      // The regions of the placed layout, under everything: a press on a region's empty ground opens its cluster (the name is its keyboard door).
                      layout.regions.map((region) =>
                          h("div", {
                              key: `region:${region.id}`,
                              className: "starci-knowledge-region",
                              "data-cluster": region.id,
                              "data-tone": tones.get(region.id),
                              "data-pressable": onOpenCluster === undefined ? undefined : "true",
                              "aria-hidden": true,
                              style: { left: region.x, top: region.y, inlineSize: region.width, blockSize: region.height },
                              ...(onOpenCluster === undefined
                                  ? {}
                                  : {
                                        onClick: () => {
                                            pressCluster(region.id)
                                        },
                                    }),
                          }),
                      ),
                      h(
                          "svg",
                          { className: "starci-knowledge-lines", width: layout.width, height: layout.height, "aria-hidden": true },
                          lines.flatMap(([fromId, toId]) => {
                              // In focus mode a line is drawn only while one of its ends is the active bubble.
                              if (focusMode && fromId !== active && toId !== active) return []
                              const from = at.get(fromId)
                              const to = at.get(toId)
                              if (from === undefined || to === undefined || from === to) return []
                              const length = Math.hypot(to.x - from.x, to.y - from.y)
                              if (length === 0) return []
                              const ux = (to.x - from.x) / length
                              const uy = (to.y - from.y) / length
                              const raised = active === fromId || active === toId
                              // A directed link draws the open V with its point on the rim of the bubble it points at; the line runs on into the V.
                              const headAtTo = heads.has(headKey(fromId, toId))
                              const headAtFrom = heads.has(headKey(toId, fromId))
                              const leave = from.r + (headAtFrom ? HEAD_INSET : 0)
                              const reach = to.r + (headAtTo ? HEAD_INSET : 0)
                              return [
                                  h("line", {
                                      key: `${fromId}>${toId}`,
                                      className: "starci-knowledge-line",
                                      "data-active": raised ? "true" : undefined,
                                      "data-from": fromId,
                                      "data-to": toId,
                                      "data-directed": headAtTo || headAtFrom ? "true" : undefined,
                                      x1: from.x + ux * leave,
                                      y1: from.y + uy * leave,
                                      x2: to.x - ux * reach,
                                      y2: to.y - uy * reach,
                                  }),
                                  ...(headAtTo ? [h(Head, { key: `${fromId}>${toId}:to`, x: to.x - ux * to.r, y: to.y - uy * to.r, ux, uy, active: raised })] : []),
                                  ...(headAtFrom ? [h(Head, { key: `${fromId}>${toId}:from`, x: from.x + ux * from.r, y: from.y + uy * from.r, ux: -ux, uy: -uy, active: raised })] : []),
                              ]
                          }),
                      ),
                      layout.labels.map((label) => {
                          const cluster = clusterOf(label.id)
                          const note = placedMode && cluster?.note !== undefined && cluster.note !== "" ? cluster.note : undefined
                          // A cluster's name is a button when the app opens clusters (`onOpenCluster`), else plain words; in the placed layout it sits inside its region with its note under it.
                          const pressable = onOpenCluster !== undefined
                          return h(
                              pressable ? "button" : "div",
                              {
                                  key: label.id,
                                  ...(pressable
                                      ? {
                                            type: "button",
                                            "aria-label": clusterWords(cluster),
                                            onClick: () => {
                                                pressCluster(label.id)
                                            },
                                        }
                                      : {}),
                                  className: "starci-knowledge-name",
                                  "data-cluster": label.id,
                                  "data-tone": tones.get(label.id),
                                  "data-placed": placedMode ? "true" : undefined,
                                  "data-pressable": pressable ? "true" : undefined,
                                  title: clusterWords(cluster),
                                  style: { left: label.x, top: label.y, inlineSize: label.width, blockSize: label.height },
                              },
                              placedMode ? null : h("span", { className: "starci-knowledge-name-dot", "aria-hidden": true }),
                              h(
                                  "span",
                                  { className: "starci-knowledge-name-text" },
                                  h(Text, { role: "caption", overflow: "truncate", ...(placedMode ? { isStrong: true } : {}) }, cluster?.name),
                                  note === undefined ? null : h("span", { className: "starci-knowledge-note" }, h(Text, { role: "caption", tone: tones.get(label.id) === "danger" ? "danger" : "muted", overflow: "truncate" }, note)),
                              ),
                          )
                      }),
                      // Each bubble's own name under it (`showNames`): one caption line, cut with an ellipsis; the bubble's accessible name already says it.
                      props.showNames === true
                          ? layout.names.map((name) => {
                                const item = byId.get(name.id)
                                if (item === undefined) return null
                                return h(
                                    "div",
                                    {
                                        key: `name:${name.id}`,
                                        className: "starci-knowledge-item-name",
                                        "data-id": name.id,
                                        "data-tone": tones.get(item.clusterId),
                                        "data-disabled": item.disabled === true ? "true" : undefined,
                                        "data-dim": dim(name.id) ? "true" : undefined,
                                        "aria-hidden": true,
                                        style: { left: name.x, top: name.y, inlineSize: name.width, blockSize: name.height },
                                    },
                                    h(Text, { role: "caption", overflow: "truncate" }, item.name),
                                )
                            })
                          : null,
                      layout.bubbles.map((bubble) => {
                          const item = byId.get(bubble.id)
                          if (item === undefined) return null
                          // A disabled item keeps its name card (pointing at it) but takes no click, no Enter and no Tab stop.
                          const off = item.disabled === true
                          // The mark inside the ground the layout keeps (a circle of radius r): a square's corners stay inside the gap, a dot is the smaller look.
                          const side = Math.max(10, bubble.r * 2 * (MARK_SIDE[item.kind] ?? 1))
                          return h(
                              "button",
                              {
                                  key: bubble.id,
                                  type: "button",
                                  className: "starci-knowledge-bubble",
                                  "data-id": bubble.id,
                                  "data-kind": item.kind,
                                  "data-state": item.state,
                                  "data-tone": tones.get(item.clusterId),
                                  "data-disabled": off ? "true" : undefined,
                                  "data-dim": dim(bubble.id) ? "true" : undefined,
                                  "aria-disabled": off ? true : undefined,
                                  tabIndex: off ? -1 : undefined,
                                  "aria-label": describe(item, words),
                                  style: { left: bubble.x - side / 2, top: bubble.y - side / 2, inlineSize: side, blockSize: side },
                                  onClick: () => {
                                      // A disabled bubble opens nothing (it may still be focused by a tap); the click that ends a pan over it is spent here too.
                                      press(bubble.id, off)
                                  },
                                  onPointerEnter: (event: PointerEvent) => {
                                      if (event.pointerType === "mouse") setHover(bubble.id)
                                  },
                                  onPointerLeave: () => {
                                      setHover(null)
                                  },
                                  onFocus: () => {
                                      setHover(bubble.id)
                                  },
                                  onBlur: () => {
                                      setHover(null)
                                  },
                              },
                              item.state === undefined ? null : h(Glyph, { state: item.state }),
                          )
                      }),
                  ),
        ),
        // The name card of the hovered, focused or tapped bubble: the Grammar Tooltip, anchored above the bubble (HeroUI places and flips it), at the page's own size.
        h(AnchoredTooltip, {
            id: tipId,
            target: active === null ? null : (canvas.current?.querySelector(`.starci-knowledge-bubble[data-id="${CSS.escape(active)}"]`) ?? null),
            isOpen: hovered !== undefined,
            placement: "top",
            content:
                hovered === undefined
                    ? null
                    : h(
                          "span",
                          { className: "starci-knowledge-tip" },
                          h(Text, { role: "label.item" }, hovered.name),
                          h(Text, { role: "caption" }, [words.kindLabels?.[hovered.kind], words.weightLabel?.(hovered.weight)].filter((part): part is string => part !== undefined).join(" · ")),
                          hoveredSource === undefined ? null : h(Text, { role: "caption" }, `${props.sourceLabel === undefined ? "" : `${props.sourceLabel} `}${hoveredSource.name}`),
                      ),
        }),
    )
}

/**
 * The knowledge map of an app: topic clusters, a bubble for each item sized by its weight, a line from each item to the one it came from and one for each
 * link between two items (every pair drawn once, an arrowhead at each end a directed link points at, so it also draws a learning roadmap). A `disabled` item
 * is muted and never opened. A bordered dot-grid panel with 40px zoom buttons (in, out, fit) and a legend; hover shows a bubble's name card, a
 * click calls `onOpen(id)`. `showNames` writes each bubble's name under it (the layout keeps the room); `linesOn: "focus"` draws only the lines of the
 * bubble pointed at, focused or tapped, and dims the rest (a finger's first tap focuses, the second opens), so a roadmap of many links stays readable. It opens fitted, never under the readable floor; on a phone the clusters stand two across, top-down. A finger drags it, pinches it
 * and double-taps it. The layout is seeded: the same clusters and items always stand in the same
 * places. Every word is the app's.
 *
 * Placed: when any item carries a `place` (an embedding the app projected to two dimensions), the map is laid out by place (`layoutPlaced`): every
 * cluster is a region (the rounded box round its items, tinted in its tone, outlined in the danger tone for a `danger` cluster) with its name and `note`
 * inside at the top. With `onOpenCluster`, a cluster's name (and its region's ground) opens the cluster. A `document` is a rounded square, a `fact` a dot
 * and a `question` a ring in the danger tone in either layout.
 */
export const KnowledgeMap = (props: KnowledgeMapProps): ReactElement => {
    const { clusters, items, label, isLoading = false, emptyLabel, legend } = props
    const columns = useLayoutDirection<"wide" | "phone">("wide", "phone") === "phone" ? PHONE_COLUMNS : undefined
    const names = props.showNames === true
    // Any item with a place lays the map out by place (each cluster a region); otherwise the seeded force layout of clusters on a grid.
    const layout = useMemo(
        () =>
            isPlaced(items)
                ? layoutPlaced(clusters, items, { links: props.links ?? [] })
                : layoutKnowledge(clusters, items, { links: props.links ?? [], names, ...(columns === undefined ? {} : { maxColumns: columns }) }),
        [clusters, items, props.links, columns, names],
    )
    const tones = useMemo(() => toneOf(clusters), [clusters])

    const frame = { className: "starci-graph starci-knowledge", role: "region", "aria-label": label }
    if (isLoading) return h("div", { ...frame, "aria-busy": true }, h(MapSkeleton))
    if (layout.bubbles.length === 0) return h("div", { ...frame, "data-empty": true }, emptyLabel === undefined ? null : h("p", { className: "starci-knowledge-empty" }, emptyLabel))

    return h("div", frame, h(MapView, { ...props, layout, tones, phone: columns !== undefined }), legend === undefined || legend.length === 0 ? null : h(Legend, { items: legend }))
}
