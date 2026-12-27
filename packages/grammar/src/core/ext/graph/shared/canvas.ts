"use client"

import { Background, MiniMap, ReactFlow, ReactFlowProvider, useReactFlow, useStore, useStoreApi, type Edge, type EdgeTypes, type Node, type NodeChange, type NodeTypes } from "@xyflow/react"
import { createElement as h, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactElement, type ReactNode } from "react"
import { roomInPort } from "../../../scrollPort.js"
import { structureKey } from "../build.js"
import { ISLANDS_WIDTH, estimateLabel, layoutFlow, type Bar, type Box, type FlowLayout, type LayoutSettings, type LinkEnds, type Measure, type SizedNode } from "../layout.js"
import { GraphSkeleton } from "./skeleton.js"
import { STYLE_RANK, dedupeRuns } from "./overlap.js"
import { isPhoneScreen, PHONE_LEAST_OPEN } from "./phone.js"
import { useGraphScheme } from "./scheme.js"
import { clearOfControls, openView, type OpenFit, type ViewRect } from "./view.js"
import { FlowZoom, zoomWords } from "./zoom.js"
import type { GraphCanvasProps, GraphPosition, GraphPositions } from "../types.js"

/** Where the nodes stand once laid out, with the saved and the dragged positions over the automatic ones; a container's box comes from its children. */
export interface Placement {
    readonly positions: Readonly<Record<string, GraphPosition>>
    readonly boxes: Readonly<Record<string, Box>>
    readonly ports: Readonly<Record<string, GraphPosition>>
    /** The fork and merge bars of the layout, while every node stands where the layout put it (none once a person moved one). */
    readonly bars?: readonly Bar[]
}

/** A layout the canvas runs: ELK's `layoutFlow` by default, or the flow's spine layout. */
export type CanvasLayout = (sizes: readonly SizedNode[], links: readonly LinkEnds[], settings: LayoutSettings) => Promise<FlowLayout> | FlowLayout

let canvasContext: CanvasRenderingContext2D | null | undefined

/** The size of an edge label's box from the page's own font: the words at the caption size, 10px of padding each side, a 22px line. A page with no canvas gets the estimate. */
export const measureLabel: Measure = (text) => {
    if (typeof document === "undefined" || navigator.userAgent.includes("jsdom")) return estimateLabel(text)
    try {
        canvasContext ??= document.createElement("canvas").getContext("2d")
    } catch {
        canvasContext = null
    }
    if (canvasContext === null) return estimateLabel(text)
    // The label role the edge words are drawn in (label.field, 13px; src/common/ramps.css), read from the Grammar root, so the measure follows the theme.
    const page = getComputedStyle(document.querySelector(".grammar-common-root") ?? document.body)
    canvasContext.font = `${page.getPropertyValue("--grammar-weight-regular").trim()} ${page.getPropertyValue("--grammar-type-label-field-size").trim()} ${page.fontFamily}`
    return { width: Math.ceil(canvasContext.measureText(text).width) + 20, height: 22 }
}

/** The inset of the fitted and the first view, and their room on the left for the zoom buttons (16, a control, 44 at most, and at least 12). */
const FIT_INSET = 16
const CONTROLS_ROOM = 72
const px = (n: number): `${number}px` => `${String(n)}px` as `${number}px`
/** The fitted view, clear of the zoom buttons on the left: the fit button's, and the first view of a still picture (`interactive: false`) only. */
const FIT_OPTIONS = { padding: { top: px(FIT_INSET), right: px(FIT_INSET), bottom: px(FIT_INSET), left: px(CONTROLS_ROOM) }, minZoom: 0.15 } as const

/** On a phone the zoom buttons are a row along the TOP (an app's sticky bottom bar cannot cover them): the room they take. */
export const PHONE_CONTROLS_ROOM = 64
const PHONE_FIT_OPTIONS = { padding: { top: px(PHONE_CONTROLS_ROOM), right: px(FIT_INSET), bottom: px(FIT_INSET), left: px(FIT_INSET) }, minZoom: 0.15 } as const

/** What a graph hands the shared canvas: the sizes to lay out, its links, its drawn edges, and how its nodes are built once they have positions. */
export interface CanvasInput extends GraphCanvasProps {
    readonly sizes: readonly SizedNode[]
    readonly links: readonly LinkEnds[]
    readonly rfEdges: readonly Edge[]
    readonly makeNodes: (placement: Placement, selectedId: string | null) => Node[]
    /** Where each output port ended, by `portKey`. */
    readonly nodeTypes: NodeTypes
    readonly edgeTypes: EdgeTypes
    /** The node the first view is centred on when even the least fitted zoom (`LEAST_FIT`) cannot show the whole graph: the app's `focusId` over the mode's own choice. */
    readonly focusId?: string | undefined
    /** Drawn under the canvas (the legend). */
    readonly footer?: ReactNode
    /** The layout to run; default ELK's `layoutFlow`. */
    readonly runLayout?: CanvasLayout
    /**
     * The layout's routes are final (the spine layout): every edge is drawn on its route as given, ending as its route says (an arrow, a junction dot, or
     * nothing on a merge bar), and no shared stretch is cut short (`onceDrawn` is not run).
     */
    readonly routed?: boolean
    /**
     * The least zoom the first view and the fit button go down to, so a long graph keeps readable nodes and the person pans the rest (default 0.15 for the fit
     * button, `LEAST_FIT` for the first view); `fitWidth` fits the frame's width only, never the height of a tall graph.
     */
    readonly leastZoom?: number
    readonly fitWidth?: boolean
    /** The least zoom the FIRST view goes down to (the fit button still shows the whole graph): a larger graph opens at it, on its focus or its start. */
    readonly openLeast?: number
    /**
     * Measure, don't guess: once the cards are drawn, where each handle really stands (xyflow's handle bounds) is read back, and when a port the layout was
     * given stands more than a pixel off it, the graph is laid out once more with the measured ports, so every edge leaves exactly from its row's dot.
     * `portOf` names the layout port of a handle id (undefined: not a port). Left out, nothing is measured.
     */
    readonly portOf?: (handleId: string) => string | undefined
}

/** The measured place of each port of each node, in the node's frame. */
type MeasuredPorts = Readonly<Record<string, Readonly<Record<string, GraphPosition>>>>

/** The sizes with each port moved to where its handle was measured, along its own side (an east port keeps the card's right edge and takes the measured y). */
const withMeasured = (sizes: readonly SizedNode[], measured: MeasuredPorts): readonly SizedNode[] =>
    Object.keys(measured).length === 0
        ? sizes
        : sizes.map((size) => {
              const own = measured[size.id]
              if (own === undefined || size.ports === undefined) return size
              return {
                  ...size,
                  ports: size.ports.map((port) => {
                      const at = own[port.id]
                      if (at === undefined || port.at === undefined) return port
                      const vertical = port.side === "EAST" || port.side === "WEST"
                      return { ...port, at: vertical ? { x: port.at.x, y: Math.round(at.y) } : { x: Math.round(at.x), y: port.at.y } }
                  }),
              }
          })

/** Reads every drawn handle's centre back and reports the ports that stand more than a pixel off where the layout put them. */
const PortProbe = ({ sizes, portOf, onMeasured }: { readonly sizes: readonly SizedNode[]; readonly portOf: (handleId: string) => string | undefined; readonly onMeasured: (ports: MeasuredPorts) => void }): null => {
    const lookup = useStore((state) => state.nodeLookup)
    useEffect(() => {
        const parents = new Set(sizes.flatMap((size) => (size.parentId === undefined ? [] : [size.parentId])))
        const found: Record<string, Record<string, GraphPosition>> = {}
        let off = false
        for (const size of sizes) {
            // A frame's exits are placed from the layout itself: only a card's or a diamond's handles are read back.
            if (parents.has(size.id) || size.ports === undefined) continue
            const bounds = lookup.get(size.id)?.internals.handleBounds
            if (bounds === undefined) return
            const own: Record<string, GraphPosition> = {}
            for (const handle of [...(bounds.source ?? []), ...(bounds.target ?? [])]) {
                const port = handle.id === null || handle.id === undefined ? undefined : portOf(handle.id)
                const given = port === undefined ? undefined : size.ports.find((candidate) => candidate.id === port)
                if (port === undefined || given?.at === undefined) continue
                const at = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }
                own[port] = at
                const vertical = given.side === "EAST" || given.side === "WEST"
                if (Math.abs((vertical ? at.y : at.x) - (vertical ? given.at.y : given.at.x)) > 1) off = true
            }
            found[size.id] = own
        }
        if (off) onMeasured(found)
    }, [lookup, sizes, portOf, onMeasured])
    return null
}

interface Placed {
    readonly key: string
    readonly layout: FlowLayout
}

const NO_POSITIONS: GraphPositions = {}

/** The edges on ELK's routes with every shared stretch drawn once (contexts/grammar/rule/ext/graph.shared-line): the stronger state keeps it, the other meets it at a junction. */
const onceDrawn = (edges: readonly Edge[], routes: FlowLayout["routes"]): Edge[] => {
    const ranked = edges.flatMap((edge) => {
        const route = routes[edge.id]
        const style = (edge.data as { readonly style?: string } | undefined)?.style ?? "plain"
        return route === undefined || style === "back" ? [] : [{ id: edge.id, points: route.points, rank: STYLE_RANK[style] ?? 3 }]
    })
    const once = dedupeRuns(ranked)
    return edges.map((edge) => {
        const route = routes[edge.id]
        const drawn = once.get(edge.id)
        if (route === undefined) return edge
        return { ...edge, data: { ...edge.data, route: drawn === undefined ? route : { ...route, points: drawn.points }, joinStart: drawn?.joinStart === true, joinEnd: drawn?.joinEnd === true } }
    })
}

/** The edges on final routes: each as the layout drew it, its end as the route says. */
const asRouted = (edges: readonly Edge[], routes: FlowLayout["routes"]): Edge[] =>
    edges.map((edge) => {
        const route = routes[edge.id]
        if (route === undefined) return edge
        return { ...edge, data: { ...edge.data, route, joinStart: false, joinEnd: route.end === "join", bareEnd: route.end === "bar" } }
    })

/** The saved positions that still name a node of this graph. */
const known = (saved: GraphPositions, sizes: readonly SizedNode[]): GraphPositions => {
    const ids = new Set(sizes.map((size) => size.id))
    return Object.fromEntries(Object.entries(saved).filter(([id]) => ids.has(id)))
}

/** The height of a laid-out drawing in graph units: its top-level nodes from the highest top to the lowest bottom (a child sits inside its container's box). */
const contentHeight = (layout: FlowLayout, sizes: readonly SizedNode[]): number => {
    const tops = sizes.flatMap((node) => {
        const at = layout.positions[node.id]
        const box = layout.boxes[node.id]
        return node.parentId !== undefined || at === undefined || box === undefined ? [] : [[at.y, at.y + box.height] as const]
    })
    if (tops.length === 0) return 0
    return Math.max(...tops.map(([, bottom]) => bottom)) - Math.min(...tops.map(([top]) => top))
}

/** The first view's room round the graph: the zoom buttons on the left. */
const OPEN_INSETS = { top: FIT_INSET, right: FIT_INSET, bottom: FIT_INSET, left: CONTROLS_ROOM } as const

/** The first view: the whole graph fitted (100% or less), centred (`openView`); on a phone never under the readable zoom, a larger graph opening on its focus. */
const FocusStep = ({ id, fit }: { readonly id: string | undefined; readonly fit: OpenFit }): null => {
    const flow = useReactFlow()
    const store = useStoreApi()
    // Every node measured (xyflow's useNodesInitialized stays false for nodes given a width and height).
    const ready = useStore((state) => state.nodeLookup.size > 0 && [...state.nodeLookup.values()].every((node) => (node.measured.width ?? 0) > 0))
    const measured = useStore((state) => state.width > 0 && state.height > 0)
    const opened = useRef(false)
    const later = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    useEffect(
        () => () => {
            clearTimeout(later.current)
        },
        [],
    )
    useEffect(() => {
        if (!ready || !measured || opened.current) return
        const { width, height } = store.getState()
        const nodes = flow.getNodes()
        // The focus, else the start: the highest step, then the first from the left.
        const node = (id === undefined ? undefined : flow.getNode(id)) ?? [...nodes].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)[0]
        const internal = node === undefined ? undefined : flow.getInternalNode(node.id)
        if (internal === undefined) return
        opened.current = true
        const { x, y } = internal.internals.positionAbsolute
        const focus = { x, y, width: internal.measured.width ?? 0, height: internal.measured.height ?? 0 }
        const phone = isPhoneScreen()
        const insets = phone ? { top: PHONE_CONTROLS_ROOM, right: FIT_INSET, bottom: FIT_INSET, left: FIT_INSET } : OPEN_INSETS
        const centred = openView({ width, height }, flow.getNodesBounds(nodes.filter((each) => each.parentId === undefined)), focus, insets, phone ? { ...fit, least: Math.max(PHONE_LEAST_OPEN, fit.least ?? 0) } : fit)
        // The zoom buttons cover no step at the first view: a step under them is moved off the start edge or below the bottom, the focus kept in view.
        const dom = store.getState().domNode
        const buttons = dom?.querySelector(".starci-graph-zoom")?.getBoundingClientRect()
        const pane = dom?.getBoundingClientRect()
        const parents = new Set(nodes.flatMap((each) => (each.parentId === undefined ? [] : [each.parentId])))
        const steps = nodes.flatMap((each) => {
            const inner = parents.has(each.id) ? undefined : flow.getInternalNode(each.id)
            return inner === undefined ? [] : [{ ...inner.internals.positionAbsolute, width: inner.measured.width ?? 0, height: inner.measured.height ?? 0 }]
        })
        // A fitted view keeps the buttons' room in its insets; only a graph shown at 100% that still overflows is moved clear of them.
        const view = buttons === undefined || pane === undefined || centred.zoom !== 1 ? centred : clearOfControls(centred, { width, height }, steps, focus, { x: buttons.left - pane.left, y: buttons.top - pane.top, width: buttons.width, height: buttons.height })
        // The pan and zoom handler may not be ready on the first frame: set it now and once more (kept when the effect runs again; cleared on unmount).
        void flow.setViewport(view)
        later.current = setTimeout(() => void flow.setViewport(view), 60)
        // Once per layout (the canvas is keyed by it), when its nodes and its frame are measured: a status change, a resize or a pan never moves it.
    }, [ready, measured, id, flow, store, fit])
    return null
}

/** How long the still camera glides to the step it follows, in ms (0 under reduced motion). */
const FOLLOW_MS = 500
const followMs = (): number => (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : FOLLOW_MS)

/**
 * The view of a still picture held at its zoom floor (`GraphCanvasProps.floorZoom`), in frame pixels: the whole graph fitted when it fits at or above the
 * floor; else at the floor, centred across on `focus` (or the first step) and, down, the focus centred but the graph's top never below `FIT_INSET`.
 */
export const floorView = (frame: { readonly width: number; readonly height: number }, bounds: ViewRect, focus: ViewRect | undefined, floor: number): { readonly x: number; readonly y: number; readonly zoom: number } => {
    const fit = Math.min(1, (frame.width - 2 * FIT_INSET) / Math.max(1, bounds.width), (frame.height - 2 * FIT_INSET) / Math.max(1, bounds.height))
    if (fit >= floor || focus === undefined) {
        const zoom = Math.max(fit, floor)
        return { x: (frame.width - bounds.width * zoom) / 2 - bounds.x * zoom, y: fit >= floor ? (frame.height - bounds.height * zoom) / 2 - bounds.y * zoom : FIT_INSET - bounds.y * zoom, zoom }
    }
    const x = frame.width / 2 - (focus.x + focus.width / 2) * floor
    const y = Math.min(FIT_INSET - bounds.y * floor, frame.height / 2 - (focus.y + focus.height / 2) * floor)
    return { x, y, zoom: floor }
}

/**
 * The camera of a still picture with a zoom floor: once every node is measured it opens on the first step (or `id`), then follows `id` whenever it names
 * another step, and holds again when the frame is resized.
 */
const StillFloor = ({ id, floor }: { readonly id: string | undefined; readonly floor: number }): null => {
    const flow = useReactFlow()
    const ready = useStore((state) => state.nodeLookup.size > 0 && [...state.nodeLookup.values()].every((node) => (node.measured.width ?? 0) > 0))
    const width = useStore((state) => state.width)
    const height = useStore((state) => state.height)
    // The step the camera showed last (undefined before the first view), so only a change of step glides.
    const shown = useRef<{ readonly id: string | undefined } | undefined>(undefined)
    useEffect(() => {
        if (!ready || width === 0 || height === 0) return
        const nodes = flow.getNodes().filter((node) => node.parentId === undefined)
        const boxOf = (nodeId: string): ViewRect | undefined => {
            const inner = flow.getInternalNode(nodeId)
            return inner === undefined ? undefined : { ...inner.internals.positionAbsolute, width: inner.measured.width ?? 0, height: inner.measured.height ?? 0 }
        }
        const first = [...nodes].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)[0]
        const followed = id === undefined ? undefined : boxOf(id)
        const focus = followed ?? (first === undefined ? undefined : boxOf(first.id))
        // A step re-measured after a change of state reads 0 wide for a frame: wait for its size.
        if (focus !== undefined && focus.width === 0) return
        const moving = shown.current !== undefined && shown.current.id !== id
        shown.current = { id }
        void flow.setViewport(floorView({ width, height }, flow.getNodesBounds(nodes), focus, floor), moving ? { duration: followMs() } : undefined)
    }, [ready, width, height, id, floor, flow])
    return null
}

/** The least height (20rem) a `pane` graph is cut down to, and the most of its hosts' own foot kept under it. */
const ROOM_MIN_PX = 320
const ROOM_FOOT_MAX_PX = 48

/**
 * A `pane` graph a person works in takes the height its pane has left: from its own top (the pane unscrolled) to the foot of the scroll port, less the foot
 * its hosts keep under it. Written as `--starci-graph-room`; a graph that starts below the first screen, and a phone, keep the stylesheet's own height.
 */
const usePaneRoom = (ref: { readonly current: HTMLDivElement | null }, enabled: boolean): void => {
    useLayoutEffect(() => {
        const frame = ref.current
        if (frame === null) return undefined
        const measure = (): void => {
            const { height, offset } = enabled && !isPhoneScreen() ? roomInPort(frame) : { height: 0, offset: 0 }
            if (offset >= height) {
                frame.style.removeProperty("--starci-graph-room")
                delete frame.dataset.room
                return
            }
            let foot = 0
            let at = frame.parentElement
            for (; at !== null && foot < ROOM_FOOT_MAX_PX && !/auto|scroll/.test(getComputedStyle(at).overflowY); at = at.parentElement) {
                const style = getComputedStyle(at)
                foot += (Number.parseFloat(style.paddingBottom) || 0) + (Number.parseFloat(style.borderBottomWidth) || 0)
            }
            // The port's own foot and the frame's border are inside its scroll height: left out, the port scrolls by those few pixels.
            const own = (at === null ? 0 : Number.parseFloat(getComputedStyle(at).paddingBottom) || 0) + frame.offsetHeight - frame.clientHeight
            const room = `${String(Math.floor(Math.max(ROOM_MIN_PX, height - offset - own - Math.min(ROOM_FOOT_MAX_PX, foot))))}px`
            if (frame.style.getPropertyValue("--starci-graph-room") !== room) frame.style.setProperty("--starci-graph-room", room)
            frame.dataset.room = "true"
        }
        measure()
        window.addEventListener("resize", measure)
        const resizes = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure)
        resizes?.observe(frame.closest(".starci-core-page") ?? frame.parentElement ?? frame)
        return () => {
            resizes?.disconnect()
            window.removeEventListener("resize", measure)
        }
    })
}

const Canvas = (props: CanvasInput): ReactElement => {
    const anchor = useRef<HTMLDivElement | null>(null)
    const scheme = useGraphScheme(anchor)
    const { links, rfEdges, makeNodes, nodeTypes, edgeTypes, label, direction = "LR", islands = "wrap", islandsWidth = ISLANDS_WIDTH, isLoading = false, emptyLabel, selectedId, onSelect, onNodePress } = props
    const editable = props.editable === true
    const interactive = props.interactive !== false
    usePaneRoom(anchor, interactive && props.height === "pane")
    // The ports measured on the drawn cards, for the structure they were measured on (a new structure starts from the model's own ports again).
    const base = `${structureKey(props.sizes, links, direction, islands, islandsWidth)}${props.routed === true ? ":routed" : ""}`
    const [measuredPorts, setMeasuredPorts] = useState<{ readonly base: string; readonly ports: MeasuredPorts } | undefined>(undefined)
    const sizes = useMemo(() => (measuredPorts?.base === base ? withMeasured(props.sizes, measuredPorts.ports) : props.sizes), [props.sizes, measuredPorts, base])
    const key = sizes === props.sizes ? base : `${structureKey(sizes, links, direction, islands, islandsWidth)}${props.routed === true ? ":routed" : ""}`
    const [placed, setPlaced] = useState<Placed | undefined>(undefined)
    const [own, setOwn] = useState<string | null>(null)
    const [ownMoved, setOwnMoved] = useState<GraphPositions>(NO_POSITIONS)
    const [live, setLive] = useState<GraphPositions>(NO_POSITIONS)
    const selected = selectedId === undefined ? own : selectedId
    const moved = props.positions ?? ownMoved

    useEffect(() => {
        let current = true
        const run = props.runLayout ?? layoutFlow
        void Promise.resolve(run(sizes, links, { direction, islands, width: islandsWidth, measure: measureLabel })).then((layout) => {
            if (current) setPlaced({ key, layout })
        })
        return () => {
            current = false
        }
        // The layout depends on the structure (ids, sizes, ports, edge ends, direction, islands) only, never on a status or a label.
    }, [key])

    const select = (id: string | null): void => {
        if (selectedId === undefined) setOwn(id)
        onSelect?.(id)
    }
    const press = (id: string): void => {
        select(id)
        onNodePress?.(id)
    }
    const commit = (next: GraphPositions): void => {
        setOwnMoved(next)
        setLive(NO_POSITIONS)
        props.onPositionsChange?.(next)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
        if (event.key === "Escape") {
            select(null)
            return
        }
        if (event.key !== "Enter" && event.key !== " ") return
        const target = event.target as Element
        if (target.closest("a") !== null) return // a link node owns Enter
        const id = target.closest(".react-flow__node")?.getAttribute("data-id")
        if (id !== null && id !== undefined) press(id)
    }
    const onNodesChange = (changes: NodeChange[]): void => {
        if (!editable) return
        const drag = changes.flatMap((change) => (change.type === "position" && change.position !== undefined ? [[change.id, change.position] as const] : []))
        if (drag.length > 0) setLive((current) => ({ ...current, ...Object.fromEntries(drag) }))
    }

    const heightAttr = props.height === undefined || props.height === "frame" ? undefined : props.height
    const frame = { className: "starci-graph", role: "region", "aria-label": label, "data-height": heightAttr, ref: anchor }
    const ready = placed?.key === key ? placed.layout : undefined
    // `height="content"`: the frame hugs the drawing at 100% (the fit insets round it), capped by the theme's most; the CSS keeps its 20rem least.
    // A still or read-only `pane` hugs too, up to the pane: a flow of two or three steps does not stand in a tall empty frame. An editable one keeps the whole pane to drag in.
    const hugs = props.height === "content" || (props.height === "pane" && !editable)
    const drawnHeight = ready === undefined ? undefined : contentHeight(ready, sizes)
    // The canvas takes that height (a legend under it adds its own); the frame grows round both. The CSS clamps it (`[data-hugs]`, shared/styles.css).
    const frameHeight = hugs ? { style: { blockSize: "auto" } } : {}
    const canvasHeight = hugs && drawnHeight !== undefined ? { "data-hugs": true, style: { "--starci-graph-drawn-block-size": `${String(drawnHeight + FIT_INSET + (isPhoneScreen() && interactive ? PHONE_CONTROLS_ROOM : FIT_INSET))}px` } as CSSProperties } : {}

    if (isLoading) return h("div", { ...frame, "aria-busy": true }, h(GraphSkeleton))
    if (sizes.length === 0) return h("div", { ...frame, "data-empty": true }, emptyLabel === undefined ? null : h("p", { className: "starci-graph-empty" }, emptyLabel))
    if (ready === undefined) return h("div", { ...frame, "aria-busy": true }, h(GraphSkeleton))

    const merged = { ...ready.positions, ...known(moved, sizes), ...live }
    const openLeast = props.openLeast ?? props.leastZoom
    const openFit: OpenFit = { ...(openLeast === undefined ? {} : { least: openLeast }), ...(props.fitWidth === true ? { widthOnly: true } : {}) }
    // While every node stands where ELK put it the edges run on the routes ELK gave them; once a person moves one, they are drawn between the handles.
    const arranged = Object.keys(known(moved, sizes)).length === 0 && Object.keys(live).length === 0
    const nodes = makeNodes({ positions: merged, boxes: ready.boxes, ports: ready.ports, ...(arranged && ready.bars !== undefined ? { bars: ready.bars } : {}) }, selected).map((node) => ({ ...node, draggable: editable }))
    const controls =
        props.showControls === false || !interactive
            ? null
            : h(FlowZoom, {
                  words: zoomWords(props.ariaLabelConfig as Readonly<Record<string, string>> | undefined),
                  fitOptions: { ...(isPhoneScreen() ? PHONE_FIT_OPTIONS : FIT_OPTIONS), ...(props.leastZoom === undefined ? {} : { minZoom: props.leastZoom }) },
                  ...(editable && props.resetLabel !== undefined ? { reset: { label: props.resetLabel, onPress: () => { commit(NO_POSITIONS) } } } : {}),
              })

    return h(
        "div",
        { ...frame, ...frameHeight, "data-editable": editable ? "true" : undefined, onKeyDown },
        h(
            "div",
            { className: "starci-graph-canvas", ...canvasHeight },
            h(
                ReactFlow,
                {
                    key,
                    nodes,
                    edges: arranged ? (props.routed === true ? asRouted(rfEdges, ready.routes) : onceDrawn(rfEdges, ready.routes)) : [...rfEdges],
                    nodeTypes,
                    edgeTypes,
                    // Every graph opens fitted (FocusStep, `openView`): the whole graph, centred, never enlarged; a still picture too.
                    fitView: !interactive && props.floorZoom === undefined,
                    fitViewOptions: FIT_OPTIONS,
                    defaultViewport: { x: 0, y: 0, zoom: 1 },
                    minZoom: 0.1,
                    maxZoom: 2,
                    nodesDraggable: editable,
                    nodesConnectable: false,
                    elementsSelectable: false,
                    panOnDrag: interactive,
                    zoomOnScroll: interactive,
                    zoomOnPinch: interactive,
                    zoomOnDoubleClick: interactive,
                    preventScrolling: interactive,
                    onNodesChange,
                    onNodeDragStop: (_event: unknown, node: Node) => {
                        commit({ ...known(moved, sizes), ...live, [node.id]: node.position })
                    },
                    onNodeClick: (_event: unknown, node: Node) => {
                        // A fork or merge bar is drawing, not a step: it is never pressed.
                        if (node.type === "bar") return
                        press(node.id)
                    },
                    onPaneClick: () => {
                        select(null)
                    },
                    proOptions: { hideAttribution: true },
                    // xyflow's root class is a theme scope: it names the scheme the frame stands in, never a fixed light one.
                    colorMode: scheme,
                    ...(props.ariaLabelConfig === undefined ? {} : { ariaLabelConfig: props.ariaLabelConfig }),
                },
                h(Background, { gap: 22, size: 1.4, color: "var(--_graph-grid)" }),
                interactive ? h(FocusStep, { id: props.focusId, fit: openFit }) : props.floorZoom === undefined ? null : h(StillFloor, { id: props.focusId, floor: props.floorZoom }),
                props.portOf === undefined || !arranged ? null : h(PortProbe, { sizes, portOf: props.portOf, onMeasured: (ports: MeasuredPorts) => { setMeasuredPorts((current) => (current?.base === base && current.ports === ports ? current : { base, ports })) } }),
                controls,
                props.minimap === true && interactive ? h(OverviewMap, { label: props.minimapLabel }) : null,
            ),
        ),
        props.footer ?? null,
    )
}

/** The narrowest and the lowest canvas (screen px) that carry the overview map: under them (a drawer, a side pane, a short pane) the map would stand on the steps. */
const MINIMAP_LEAST_WIDTH = 640
const MINIMAP_LEAST_HEIGHT = 400

const OverviewMap = ({ label }: { readonly label: string | undefined }): ReactElement | null => {
    const wide = useStore((state) => state.width >= MINIMAP_LEAST_WIDTH && state.height >= MINIMAP_LEAST_HEIGHT)
    return wide ? h(MiniMap, { pannable: true, zoomable: true, className: "starci-graph-minimap", ...(label === undefined ? {} : { ariaLabel: label }) }) : null
}

/** The canvas both graphs share: laid out by ELK, panned and zoomed, fitted when it opens, selectable, draggable when `editable`, a skeleton while loading. */
export const GraphCanvas = (props: CanvasInput): ReactElement => h(ReactFlowProvider, null, h(Canvas, props))
