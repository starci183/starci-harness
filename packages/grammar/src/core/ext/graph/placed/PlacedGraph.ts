"use client"

import { EdgeLabelRenderer, useReactFlow, useStore, type Edge, type EdgeProps, type EdgeTypes, type Node, type NodeProps, type NodeTypes, type ReactFlowInstance } from "@xyflow/react"
import { createElement as h, Fragment, useCallback, useEffect, useMemo, useRef, type MouseEvent, type ReactElement, type ReactNode } from "react"
import type { FlowLayout, SizedNode } from "../layout.js"
import { FLOW_NEAR_ZOOM, FLOW_READABLE_ZOOM, FLOW_WHOLE_ZOOM } from "../readableZoom.js"
import { GraphCanvas, type Placement } from "../shared/canvas.js"
import type { GraphCanvasProps, GraphPosition } from "../types.js"

/** What a page can ask of the camera of a placed graph without importing `@xyflow/react`. */
export interface GraphCamera {
    readonly center: (id: string) => void
    readonly fit: () => void
}

/** Context handed to a placed node's `render` slot. */
export interface PlacedGraphNodeRenderContext {
    readonly id: string
    readonly selected: boolean
}

/** Context handed to a placed edge's `render` and `renderLabel` slots. */
export interface PlacedGraphEdgeRenderContext {
    readonly id: string
    readonly source: string
    readonly target: string
}

/** One node already placed by the caller's layout: centre `position`, box `width`/`height`, and its `render` slot. */
export interface PlacedGraphNode {
    readonly id: string
    /** Centre of the node's box (matching xyflow `nodeOrigin` 0.5 and ELK/step layout centres). */
    readonly position: GraphPosition
    readonly width: number
    readonly height: number
    readonly kind?: "step" | "shape" | "jump" | "custom"
    readonly render: (context: PlacedGraphNodeRenderContext) => ReactNode
}

/** One routed road of a placed graph: its endpoints, wire renderer, and optional edge-label slot (e.g. an insert action). */
export interface PlacedGraphEdge {
    readonly id: string
    readonly source: string
    readonly target: string
    readonly sourcePort?: string
    readonly targetPort?: string
    readonly render: (context: PlacedGraphEdgeRenderContext) => ReactNode
    /** Optional overlay rendered inside xyflow's `EdgeLabelRenderer` (e.g. a road insert menu). */
    readonly renderLabel?: (context: PlacedGraphEdgeRenderContext) => ReactNode
}

/** One line of a placed graph's reader list: a step or a road in words, keyed by its node or edge id. */
export interface PlacedGraphReaderLine {
    readonly id: string
    readonly text: string
    /** The step the run (or the story) is at: its line carries `aria-current="step"`. At most one node line is current. */
    readonly isCurrent?: boolean
}

/**
 * The graph in words for a screen reader (A21, item 4): a visually hidden ordered list of the steps (`nodesLabel`), one keyed item per node, the
 * current one marked `aria-current="step"`, then a list of the roads (`edgesLabel`) when there are any. The words are the app's.
 */
export interface PlacedGraphReader {
    readonly nodesLabel: string
    readonly nodes: readonly PlacedGraphReaderLine[]
    readonly edgesLabel: string
    readonly edges: readonly Omit<PlacedGraphReaderLine, "isCurrent">[]
}

/**
 * A graph whose nodes and roads are already laid out by the caller (`PlacedGraph`, A19-19):
 * owns the ext's frame, height facts (`frame | content | pane | stage | inline | panel`), dot grid, zoom, overview map,
 * camera bridge (`onCamera`, `followId`), typed node/edge/edge-label slots, and optional router link interception (`onNavigate`).
 * Accepts no `className` and no `style`.
 */
export interface PlacedGraphProps
    extends Pick<
        GraphCanvasProps,
        "label" | "height" | "isLoading" | "emptyLabel" | "interactive" | "showControls" | "minimap" | "minimapLabel" | "focusId" | "floorZoom" | "ariaLabelConfig" | "selectedId" | "onSelect" | "onNodePress"
    > {
    readonly nodes: readonly PlacedGraphNode[]
    readonly edges: readonly PlacedGraphEdge[]
    /** The first view fits the frame's width, never the height of a tall graph: a tall flow opens at up to 100% and is panned down. Off unless asked; an interactive canvas only. */
    readonly fitWidth?: boolean
    /** The node the camera centres on whenever it changes (the pressed step, or the active replay step). */
    readonly followId?: string | null
    /** Hands the page the camera of the canvas (`center`, `fit`) without importing `@xyflow/react`. */
    readonly onCamera?: (camera: GraphCamera) => void
    /** Intercepts clicks on anchor links inside the graph for client-side routing. */
    readonly onNavigate?: (href: string) => void
    /** Drawn inside the frame under the canvas (e.g. `WireLegend`). */
    readonly footer?: ReactNode
    /** The graph in words for a screen reader: keyed lists of the steps (the current one `aria-current="step"`) and the roads, visually hidden. */
    readonly reader?: PlacedGraphReader
}

type PlacedNodeData = {
    readonly render: (context: PlacedGraphNodeRenderContext) => ReactNode
}

type PlacedEdgeData = {
    readonly render: (context: PlacedGraphEdgeRenderContext) => ReactNode
    readonly renderLabel?: (context: PlacedGraphEdgeRenderContext) => ReactNode
}

const CAMERA_MS = 500
const FOCUS_ZOOM = 1.1

const cameraMs = (): number => (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : CAMERA_MS)

const cameraOf = (flow: ReactFlowInstance, zoom: number = FOCUS_ZOOM): GraphCamera => ({
    center: (id) => {
        if (flow.getNode(id) === undefined) return
        const box = flow.getNodesBounds([id])
        void flow.setCenter(box.x + box.width / 2, box.y + box.height / 2, { zoom, duration: cameraMs() })
    },
    fit: () => {
        void flow.fitView({ padding: 0.06, duration: cameraMs() })
    },
})

const CameraBridge = ({ onCamera }: { readonly onCamera: (camera: GraphCamera) => void }): null => {
    const flow = useReactFlow()
    useEffect(() => {
        onCamera(cameraOf(flow))
    }, [flow, onCamera])
    return null
}

const CameraFocus = ({ id }: { readonly id: string | null }): null => {
    const flow = useReactFlow()
    const isReady = useStore((state) => state.nodeLookup.size > 0 && [...state.nodeLookup.values()].every((node) => (node.measured.width ?? 0) > 0))
    // The step the camera stands on; undefined until the steps are measured, when the first view (fitted) is the canvas's own.
    const centred = useRef<string | null | undefined>(undefined)
    useEffect(() => {
        if (!isReady || centred.current === id) return
        const isFirst = centred.current === undefined
        centred.current = id
        if (!isFirst && id !== null) cameraOf(flow).center(id)
    }, [id, isReady, flow])
    return null
}

const PlacedNodeView = ({ id, data, selected }: NodeProps<Node<PlacedNodeData>>): ReactElement =>
    h(Fragment, null, data.render({ id, selected: selected === true }))

const PlacedEdgeView = ({ id, source, target, data }: EdgeProps<Edge<PlacedEdgeData>>): ReactElement | null => {
    if (data === undefined) return null
    const ctx: PlacedGraphEdgeRenderContext = { id, source, target }
    return h(
        Fragment,
        null,
        data.render(ctx),
        data.renderLabel === undefined ? null : h(EdgeLabelRenderer, null, data.renderLabel(ctx)),
    )
}

/** The reader list: clipped off screen by Common's visually hidden box, read in order (steps, then roads). */
const ReaderList = ({ reader }: { readonly reader: PlacedGraphReader }): ReactElement | null => {
    if (reader.nodes.length === 0 && reader.edges.length === 0) return null
    return h(
        "div",
        { className: "starci-core-visually-hidden starci-placed-graph-reader", "data-component": "PlacedGraphReader" },
        reader.nodes.length === 0
            ? null
            : h(
                  "ol",
                  { "aria-label": reader.nodesLabel, "data-reader": "nodes" },
                  reader.nodes.map((line) => h("li", { key: line.id, "data-id": line.id, ...(line.isCurrent === true ? { "aria-current": "step" as const } : {}) }, line.text)),
              ),
        reader.edges.length === 0
            ? null
            : h("ul", { "aria-label": reader.edgesLabel, "data-reader": "edges" }, reader.edges.map((line) => h("li", { key: line.id, "data-id": line.id }, line.text))),
    )
}

const NODE_TYPES: NodeTypes = { placed: PlacedNodeView }
const EDGE_TYPES: EdgeTypes = { placed: PlacedEdgeView }

const cornerOf = (node: PlacedGraphNode): GraphPosition => ({
    x: node.position.x - node.width / 2,
    y: node.position.y - node.height / 2,
})

const toRfNode = (node: PlacedGraphNode, selectedId: string | null): Node<PlacedNodeData> => ({
    id: node.id,
    type: "placed",
    position: cornerOf(node),
    selected: node.id === selectedId,
    data: { render: node.render },
    style: { width: node.width, height: node.height },
    measured: { width: node.width, height: node.height },
    draggable: false,
})

const toRfEdge = (edge: PlacedGraphEdge): Edge<PlacedEdgeData> => ({
    id: edge.id,
    type: "placed",
    source: edge.source,
    target: edge.target,
    ...(edge.sourcePort === undefined ? {} : { sourceHandle: edge.sourcePort }),
    ...(edge.targetPort === undefined ? {} : { targetHandle: edge.targetPort }),
    data: {
        render: edge.render,
        ...(edge.renderLabel === undefined ? {} : { renderLabel: edge.renderLabel }),
    },
})

/** The real box, so a step measured again is laid out, and fitted, again. */
const sizedOf = (node: PlacedGraphNode): SizedNode => ({ id: node.id, width: node.width, height: node.height })

const floorPropsOf = (props: PlacedGraphProps): Pick<GraphCanvasProps, "floorZoom" | "focusId"> => {
    const focusId = props.followId ?? props.focusId
    // A graph too large to fit opens on the step it follows, else on the app's focus.
    if (props.floorZoom === undefined) return focusId === undefined ? {} : { focusId }
    return { floorZoom: props.floorZoom, ...(focusId === undefined ? {} : { focusId }) }
}

/**
 * Use when the app places every node and draws what stands in it; not when the Grammar should lay them out: `FlowGraph`.
 *
 * The ext's graph canvas over caller-placed nodes and roads: owns height facts, camera bridge/focus,
 * typed node/edge/edge-label slots, and optional client-router navigation with no `className` or `style` surface.
 */
export const PlacedGraph = (props: PlacedGraphProps): ReactElement => {
    const { nodes, edges, onNavigate } = props
    const sizes = useMemo(() => nodes.map(sizedOf), [nodes])
    const rfEdges = useMemo(() => edges.map(toRfEdge), [edges])
    const runLayout = useCallback((): FlowLayout => {
        const positions = Object.fromEntries(nodes.map((node) => [node.id, cornerOf(node)] as const))
        const boxes = Object.fromEntries(nodes.map((node) => [node.id, { ...cornerOf(node), width: node.width, height: node.height }] as const))
        return { positions, boxes, routes: {}, ports: {} }
    }, [nodes])
    const makeNodes = useCallback((_placement: Placement, selectedId: string | null): Node[] => nodes.map((node) => toRfNode(node, selectedId)), [nodes])

    const handleClick = useCallback(
        (event: MouseEvent<HTMLDivElement>): void => {
            if (onNavigate === undefined) return
            if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            const target = event.target as Element | null
            const link = target?.closest("a[href]")
            if (link === null || link === undefined) return
            const href = link.getAttribute("href")
            if (href === null || href === "" || href.startsWith("#")) return
            event.preventDefault()
            onNavigate(href)
        },
        [onNavigate],
    )

    const followBridge = props.followId === undefined || props.floorZoom !== undefined ? null : h(CameraFocus, { id: props.followId })
    const cameraBridge = props.onCamera === undefined ? null : h(CameraBridge, { onCamera: props.onCamera })
    const canvas = h(GraphCanvas, {
        label: props.label,
        sizes,
        links: [],
        rfEdges,
        makeNodes,
        nodeTypes: NODE_TYPES,
        edgeTypes: EDGE_TYPES,
        runLayout,
        routed: true,
        direction: "TB",
        ...(props.height === undefined ? {} : { height: props.height }),
        ...(props.isLoading === undefined ? {} : { isLoading: props.isLoading }),
        ...(props.emptyLabel === undefined ? {} : { emptyLabel: props.emptyLabel }),
        ...(props.interactive === undefined ? {} : { interactive: props.interactive }),
        ...(props.showControls === undefined ? {} : { showControls: props.showControls }),
        ...(props.minimap === undefined ? {} : { minimap: props.minimap }),
        ...(props.minimapLabel === undefined ? {} : { minimapLabel: props.minimapLabel }),
        ...floorPropsOf(props),
        ...(props.fitWidth === undefined ? {} : { fitWidth: props.fitWidth }),
        // A placed flow opens whole when that needs no less than the zoom a flow is read at; a longer one opens at it, on the step it follows or its start, and is panned; one too wide for it, or a little too tall, opens smaller and whole.
        ...(props.interactive === false ? {} : { openLeast: FLOW_READABLE_ZOOM, openLeastWide: FLOW_WHOLE_ZOOM, openLeastWhole: FLOW_NEAR_ZOOM }),
        ...(props.ariaLabelConfig === undefined ? {} : { ariaLabelConfig: props.ariaLabelConfig }),
        ...(props.selectedId === undefined ? {} : { selectedId: props.selectedId }),
        ...(props.onSelect === undefined ? {} : { onSelect: props.onSelect }),
        ...(props.onNodePress === undefined ? {} : { onNodePress: props.onNodePress }),
        footer: h(Fragment, null, cameraBridge, followBridge, props.reader === undefined ? null : h(ReaderList, { reader: props.reader }), props.footer ?? null),
    })

    if (onNavigate === undefined) return canvas
    return h("div", { className: "starci-placed-graph-nav", onClick: handleClick }, canvas)
}
