"use client"

import { BaseEdge, Background, Handle, MarkerType, MiniMap, Panel, Position, ReactFlow, ReactFlowProvider, useReactFlow, useStore, useStoreApi, type Edge, type EdgeProps, type Node, type NodeProps } from "@xyflow/react"
import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement, type RefObject } from "react"
import { Focusable } from "react-aria-components"
import { Icon, IconButton, IconTile, Popover, Tooltip } from "../../../index.js"
import {
    HeroAdjustmentsHorizontal,
    HeroArrowsPointingOut,
    HeroCircleStack,
    HeroDocument,
    HeroDocumentText,
    HeroMinus,
    HeroPlus,
} from "../../../leaf/Icon/heroicons.js"
import { lengthPx } from "../../../lengthPx.js"
import { useGraphScheme } from "../shared/scheme.js"
import { PHONE_CONTROLS_ROOM } from "../shared/canvas.js"
import { isPhoneScreen } from "../shared/phone.js"
import { useGraphInPane } from "../shared/pane.js"
import { SettingsPanel, type GraphViewLabels } from "./GraphView.js"
import { fitTitles, knowledgeEdgeLine, neighbourIds, sizeNodes, type KnowledgeGraphNode } from "./boxes.js"
import { GRAPH_VIEW_DEFAULT_SETTINGS, groupColourOf, hasSeveralClusters, visibleGraph, type GraphViewBounds, type GraphViewColour, type GraphViewEdge, type GraphViewSettings } from "./model.js"

/** Every word of the knowledge graph: GraphView's words, the same keys (the canvas name, the zoom and fit buttons, the settings). */
export type KnowledgeGraphLabels = GraphViewLabels & {
    /** The overview map's accessible name ("Bản đồ thu nhỏ"); without it the map keeps xyflow's own. */
    readonly minimap?: string
}

export type KnowledgeGraphProps = {
    /** The boxes the server laid out (centre `x`, `y`; exact `width`, `height`): drawn as given, never laid out or moved. */
    readonly nodes: readonly KnowledgeGraphNode[]
    readonly edges: readonly GraphViewEdge[]
    /** The box of the whole layout, as the server sent it. The view fits and centres the nodes' own boxes (on load, on a new layout, when the pane changes size before the reader moves the view, and by the fit button); this box stands in while there are none. */
    readonly bounds: GraphViewBounds
    readonly labels: KnowledgeGraphLabels
    /** The settings, controlled; with `onSettingsChange`. Without them the canvas keeps its own, from the defaults. */
    readonly settings?: GraphViewSettings
    /** Every change of the settings. The canvas draws `nodeSize` itself; a change of a force is the app's to answer: it asks the server for a new layout. */
    readonly onSettingsChange?: (settings: GraphViewSettings) => void
    /** A node was pressed (a click, or Enter on the focused node). */
    readonly onOpen?: (node: KnowledgeGraphNode) => void
    /** The small local graph of a side panel: no settings, no overview map, smaller zoom buttons; the nodes drawn the same. */
    readonly compact?: boolean
}

type NodeData = {
    readonly node: KnowledgeGraphNode
    readonly colour?: GraphViewColour
    readonly dim: boolean
    /** 2: the title is drawn on two lines. */
    readonly lines: 1 | 2
    /** The chosen node size: the node is drawn at its own size and scaled by this. */
    readonly scale: number
}
type KnowledgeRfNode = Node<NodeData, "knowledge">

type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
type EdgeData = { readonly source: Box; readonly target: Box; readonly arrow: boolean }
type KnowledgeRfEdge = Edge<EdgeData, "floating">

/** The press of a node, shared with every node without rebuilding them. */
const OpenContext = createContext<((id: string) => void) | null>(null)

const FIT_MARGIN = 0.9
const FIT_MAX_ZOOM = 1
/**
 * 0.64.53: the fit never goes below this, so cards and chips stay at real size (titles 13 to 14px on screen); a graph larger
 * than the pane at this zoom is centred on the current note (else on its middle) and panned, never shrunk further. The compact local graph may go a little smaller.
 */
const FIT_MIN_ZOOM = 0.9
const FIT_MIN_ZOOM_COMPACT = 0.85
const MIN_ZOOM = 0.1
const MAX_ZOOM = 2
/** Room the arrowhead takes at the target end, in graph units (the marker is drawn at the line's width). */
const ARROW_GAP = 2

const KIND_ICON = { note: HeroDocumentText, record: HeroCircleStack, file: HeroDocument } as const

/** A node: a note card (IconTile 20 + title) or a record/file chip (glyph 16 + name), in its box, the title on one line or two. */
const KnowledgeNode = memo(({ id, data, width = 0, height = 0 }: NodeProps<KnowledgeRfNode>) => {
    const open = useContext(OpenContext)
    const { node, colour, dim, lines, scale } = data
    // The card is laid out at its own size and scaled as one piece, so its tile, its words and the room between them follow the node size.
    const scaled = scale === 1 ? undefined : { inlineSize: width / scale, blockSize: height / scale, transform: `scale(${String(scale)})`, transformOrigin: "0 0" }
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
        if (event.key !== "Enter" && event.key !== " ") return
        event.preventDefault()
        open?.(id)
    }
    const tone = node.tone === "danger" ? "danger" : colour
    return (
        <>
            <Handle type="target" position={Position.Top} className="starci-graph-handle starci-graph-handle-center" isConnectable={false} />
            <Tooltip
                content={node.label}
                placement="top"
                trigger={
                    <Focusable>
                        <div
                            className="starci-knowledge-graph-node"
                            role="button"
                            tabIndex={0}
                            aria-label={node.label}
                            data-kind={node.kind}
                            data-current={node.isCurrent === true ? "true" : "false"}
                            data-dim={dim ? "true" : "false"}
                            data-lines={lines}
                            style={scaled}
                            {...(tone === undefined ? {} : { "data-tone": tone })}
                            onKeyDown={onKeyDown}
                        >
                            {node.kind === "note" ? (
                                <IconTile source={KIND_ICON.note} size="item" tone={tone ?? (node.isCurrent === true ? "accent" : "neutral")} />
                            ) : (
                                <span className="starci-knowledge-graph-glyph" aria-hidden="true">
                                    <Icon source={KIND_ICON[node.kind]} usage="control" />
                                </span>
                            )}
                            <span className="starci-knowledge-graph-title">{node.label}</span>
                        </div>
                    </Focusable>
                }
            />
            <Handle type="source" position={Position.Bottom} className="starci-graph-handle starci-graph-handle-center" isConnectable={false} />
        </>
    )
})
KnowledgeNode.displayName = "KnowledgeNode"

/** A floating edge: the centre-to-centre line cut at both nodes' borders (`knowledgeEdgeLine`), never a handle's point. */
const FloatingEdge = ({ id, data, markerEnd, style }: EdgeProps<KnowledgeRfEdge>): ReactElement | null => {
    if (data === undefined) return null
    const line = knowledgeEdgeLine(data.source, data.target, data.arrow ? ARROW_GAP : 0)
    if (line === null) return null
    return <BaseEdge id={id} path={`M ${String(line.x1)} ${String(line.y1)} L ${String(line.x2)} ${String(line.y2)}`} {...(markerEnd === undefined ? {} : { markerEnd })} {...(style === undefined ? {} : { style })} />
}

const NODE_TYPES = { knowledge: KnowledgeNode }
const EDGE_TYPES = { floating: FloatingEdge }

/** The width of a title's words in the node's type (`font`: the theme's text-sm size in the canvas's family); without a 2D canvas, an estimate by its length. */
const titleMeasure = (font: string): ((words: string) => number) => {
    const context = font === "" || typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d")
    if (context === null) return (words) => words.length * 7
    context.font = font
    return (words) => context.measureText(words).width
}

/** The box round every node's own box (as `sizeNodes` gives them): what the reader sees, so it is what the view fits and centres. The server's bounds, with whatever margin they carry, stand in only for an empty graph. */
const boundsOf = (bounds: GraphViewBounds, nodes: readonly KnowledgeGraphNode[]): GraphViewBounds => {
    if (nodes.length === 0) return bounds
    const left = Math.min(...nodes.map((node) => node.x - node.width / 2))
    const top = Math.min(...nodes.map((node) => node.y - node.height / 2))
    const right = Math.max(...nodes.map((node) => node.x + node.width / 2))
    const bottom = Math.max(...nodes.map((node) => node.y + node.height / 2))
    return { left, top, width: right - left, height: bottom - top }
}

/**
 * The view that puts `bounds` in the middle of the pane above `foot` and under `head` (the room the zoom buttons keep: at the bottom of a compact canvas, at the top on a phone), as large as fits and never
 * above 100%.
 */
const boundsView = (
    bounds: GraphViewBounds,
    pane: { readonly width: number; readonly height: number },
    foot = 0,
    least = FIT_MIN_ZOOM,
    focus: { readonly x: number; readonly y: number } | null = null,
    head = 0,
): { readonly x: number; readonly y: number; readonly zoom: number } => {
    const width = Math.max(bounds.width, 1)
    const height = Math.max(bounds.height, 1)
    const room = Math.max(pane.height - head - foot, 1)
    const fits = Math.min((pane.width / width) * FIT_MARGIN, (room / height) * FIT_MARGIN)
    const zoom = Math.min(FIT_MAX_ZOOM, Math.max(least, fits))
    // an axis the graph fits is centred on the graph; one it is too big for at real size has the current note (else the middle) in the middle, the rest panned to
    const centre = {
        x: focus !== null && width * zoom > pane.width ? focus.x : bounds.left + width / 2,
        y: focus !== null && height * zoom > room ? focus.y : bounds.top + height / 2,
    }
    return { zoom, x: pane.width / 2 - centre.x * zoom, y: head + room / 2 - centre.y * zoom }
}

/** The least gap kept between two boxes drawn closer on a phone, in graph units. */
const PHONE_BOX_GAP = 8
/** The zooms a phone tries, from real size down: names stay readable. */
const PHONE_ZOOMS = [1, 0.9, 0.8, 0.75] as const

/**
 * A phone too narrow for the server's layout: the CENTRES are drawn closer (each axis by one factor, every box keeping its size) until the whole graph fits
 * the pane with all its names, at the largest readable zoom at which no two boxes meet. Undefined when the graph already fits, or no such zoom exists.
 */
export const phoneArrange = (
    nodes: readonly KnowledgeGraphNode[],
    pane: { readonly width: number; readonly height: number },
): { readonly nodes: readonly KnowledgeGraphNode[]; readonly bounds: GraphViewBounds } | undefined => {
    if (nodes.length === 0 || pane.width <= 0 || pane.height <= 0) return undefined
    const boxes = nodes.map((node) => ({ node, width: node.width, height: node.height }))
    const lefts = Math.min(...boxes.map((box) => box.node.x - box.width / 2))
    const rights = Math.max(...boxes.map((box) => box.node.x + box.width / 2))
    const tops = Math.min(...boxes.map((box) => box.node.y - box.height / 2))
    const bottoms = Math.max(...boxes.map((box) => box.node.y + box.height / 2))
    const xs = boxes.map((box) => box.node.x)
    const ys = boxes.map((box) => box.node.y)
    const span = { x: Math.max(...xs) - Math.min(...xs), y: Math.max(...ys) - Math.min(...ys) }
    const middle = { x: Math.min(...xs) + span.x / 2, y: Math.min(...ys) + span.y / 2 }
    const widest = Math.max(...boxes.map((box) => box.width))
    const tallest = Math.max(...boxes.map((box) => box.height))
    for (const zoom of PHONE_ZOOMS) {
        const room = { width: (pane.width * FIT_MARGIN) / zoom, height: (pane.height * FIT_MARGIN) / zoom }
        if (rights - lefts <= room.width && bottoms - tops <= room.height) return undefined
        const fx = span.x === 0 ? 1 : Math.min(1, (room.width - widest) / span.x)
        const fy = span.y === 0 ? 1 : Math.min(1, (room.height - tallest) / span.y)
        if (fx <= 0 || fy <= 0) continue
        const moved = boxes.map((box) => ({ ...box, x: middle.x + (box.node.x - middle.x) * fx, y: middle.y + (box.node.y - middle.y) * fy }))
        const meet = moved.some((a, index) => moved.slice(index + 1).some((b) => Math.abs(a.x - b.x) < (a.width + b.width) / 2 + PHONE_BOX_GAP && Math.abs(a.y - b.y) < (a.height + b.height) / 2 + PHONE_BOX_GAP))
        if (meet) continue
        const left = Math.min(...moved.map((box) => box.x - box.width / 2))
        const top = Math.min(...moved.map((box) => box.y - box.height / 2))
        return {
            nodes: moved.map((box) => ({ ...box.node, x: box.x, y: box.y })),
            bounds: { left, top, width: Math.max(...moved.map((box) => box.x + box.width / 2)) - left, height: Math.max(...moved.map((box) => box.y + box.height / 2)) - top },
        }
    }
    return undefined
}

/** Hands the canvas the pane's size once measured (inside the xyflow store). */
const PaneSize = ({ onSize }: { readonly onSize: (width: number, height: number) => void }): null => {
    const width = useStore((state) => state.width)
    const height = useStore((state) => state.height)
    useEffect(() => { onSize(width, height) }, [width, height, onSize])
    return null
}

/**
 * Fits the bounds once the pane is measured, again whenever the graph changes, and again when the pane changes size (a host that gets its height after the
 * first paint, a window made wider) as long as the reader has not moved the view (`moved`). The fit button hands the view back.
 */
const FitOnLoad = ({ bounds, nodeKey, hasControls, least, focus, moved, onFit }: { readonly bounds: GraphViewBounds; readonly nodeKey: string; readonly hasControls: boolean; readonly least: number; readonly focus: { readonly x: number; readonly y: number } | null; readonly moved: RefObject<boolean>; readonly onFit: (fit: () => void) => void }): null => {
    const flow = useReactFlow()
    const store = useStoreApi()
    const paneWidth = useStore((state) => state.width)
    const paneHeight = useStore((state) => state.height)
    const done = useRef<{ readonly key: string; readonly size: string } | null>(null)
    const key = `${String(bounds.left)}:${String(bounds.top)}:${String(bounds.width)}:${String(bounds.height)}|${nodeKey}`
    useEffect(() => {
        const fit = (): void => {
            moved.current = false
            const { width, height } = store.getState()
            if (width > 0 && height > 0) void flow.setViewport(boundsView(bounds, { width, height }, 0, least, focus, hasControls && isPhoneScreen() ? PHONE_CONTROLS_ROOM : 0))
        }
        onFit(fit)
        if (paneWidth <= 0 || paneHeight <= 0) return
        const size = `${String(paneWidth)}x${String(paneHeight)}`
        const last = done.current
        done.current = { key, size }
        if (last?.key !== key || (last.size !== size && !moved.current)) fit()
    }, [paneWidth, paneHeight, key, bounds, hasControls, least, focus, moved, flow, store, onFit])
    return null
}

/** Hides the titles below the label zoom (the settings' threshold), from the canvas's zoom. */
const LabelZoom = ({ threshold, onHidden }: { readonly threshold: number | undefined; readonly onHidden: (hidden: boolean) => void }): null => {
    const below = useStore((state) => threshold !== undefined && state.transform[2] < threshold)
    useEffect(() => onHidden(below), [below, onHidden])
    return null
}

const ZoomControls = ({ labels, onZoom, onFit }: { readonly labels: KnowledgeGraphLabels; readonly onZoom: () => void; readonly onFit: () => void }): ReactElement => {
    const flow = useReactFlow()
    return (
        <Panel position="bottom-left" className="starci-graph-zoom-panel">
            <div className="starci-graph-zoom" role="group" aria-label={labels.fit}>
                <IconButton source={HeroPlus} label={labels.zoomIn} onPress={() => { onZoom(); void flow.zoomIn() }} />
                <IconButton source={HeroMinus} label={labels.zoomOut} onPress={() => { onZoom(); void flow.zoomOut() }} />
                <IconButton source={HeroArrowsPointingOut} label={labels.fit} onPress={onFit} />
            </div>
        </Panel>
    )
}

/** The overview map, only while something of the graph is out of view: with everything in view it would only cover a node. */
const Overview = ({ nodes }: { readonly nodes: ReadonlyArray<KnowledgeGraphNode> }): ReactElement | null => {
    const isCut = useStore(({ transform: [x, y, zoom], width, height }) =>
        width > 0 && nodes.some((node) => (node.x - node.width / 2) * zoom + x < -1 || (node.x + node.width / 2) * zoom + x > width + 1 || (node.y - node.height / 2) * zoom + y < -1 || (node.y + node.height / 2) * zoom + y > height + 1))
    return isCut ? <MiniMap pannable zoomable className="starci-graph-minimap" nodeBorderRadius={4} /> : null
}

const Canvas = ({ nodes: served, edges, bounds: servedBounds, labels, settings: given, onSettingsChange, onOpen, compact = false }: KnowledgeGraphProps): ReactElement => {
    const anchor = useRef<HTMLDivElement | null>(null)
    const scheme = useGraphScheme(anchor)
    const isInPane = useGraphInPane()
    const [own, setOwn] = useState<GraphViewSettings>(GRAPH_VIEW_DEFAULT_SETTINGS)
    const settings = given ?? own
    const changeSettings = (next: GraphViewSettings): void => {
        if (given === undefined) setOwn(next)
        onSettingsChange?.(next)
    }
    const [hover, setHover] = useState<string | null>(null)
    const [zoomHidden, setZoomHidden] = useState(false)
    const fitRef = useRef<() => void>(() => undefined)
    // True once the reader panned or zoomed: a pane that changes size then leaves their view alone.
    const moved = useRef(false)
    const [pane, setPane] = useState({ width: 0, height: 0 })
    const onSize = useCallback((width: number, height: number) => setPane((now) => (now.width === width && now.height === height ? now : { width, height })), [])
    // The type a title is drawn in, read once the web font is in: titles are measured in it.
    const [font, setFont] = useState("")
    useEffect(() => {
        let live = true
        const read = (): void => {
            if (!live || anchor.current === null) return
            const pixels = lengthPx(anchor.current, "--grammar-text-sm")
            if (pixels > 0) setFont([String(pixels), "px ", getComputedStyle(anchor.current).fontFamily].join(""))
        }
        const fonts = (document as Partial<Pick<Document, "fonts">>).fonts
        if (fonts === undefined) read()
        else void fonts.ready.then(read)
        return () => {
            live = false
        }
    }, [])
    const titled = useMemo(() => fitTitles(served, titleMeasure(font)), [served, font])
    // The compact canvas has no panel: it draws the nodes at their own size.
    const scale = compact ? 1 : settings.nodeSize
    const sized = useMemo(() => sizeNodes(titled.nodes, scale), [titled, scale])
    const arranged = useMemo(() => (!compact && isPhoneScreen() ? phoneArrange(sized, { width: pane.width, height: pane.height - PHONE_CONTROLS_ROOM }) : undefined), [compact, sized, pane])
    const nodes = arranged?.nodes ?? sized
    const bounds = useMemo(() => arranged?.bounds ?? boundsOf(servedBounds, sized), [arranged, sized, servedBounds])

    const shown = useMemo(() => visibleGraph(nodes, edges, settings), [nodes, edges, settings])
    const byId = useMemo(() => new Map(shown.nodes.map((node) => [node.id, node] as const)), [shown.nodes])
    const lit = useMemo(() => (hover === null ? null : neighbourIds(hover, shown.edges)), [hover, shown.edges])
    const nodeKey = useMemo(() => nodes.map((node) => node.id).join("|"), [nodes])
    // the note open now: where a graph larger than the pane is centred at real size
    const focus = useMemo(() => {
        const current = nodes.find((node) => node.isCurrent === true)
        return current === undefined ? null : { x: current.x, y: current.y }
    }, [nodes])

    const rfNodes = useMemo(
        (): KnowledgeRfNode[] =>
            shown.nodes.map((node) => {
                const { width, height } = node
                const colour = node.isCurrent === true ? undefined : groupColourOf(node, settings.groups)
                return {
                    id: node.id,
                    type: "knowledge",
                    position: { x: node.x - width / 2, y: node.y - height / 2 },
                    width,
                    height,
                    // Told to xyflow so a rebuilt node keeps its handles' places: without it, nodes rebuilt at the same size (the font arriving) lose every line.
                    measured: { width, height },
                    style: { width, height },
                    draggable: false,
                    selectable: false,
                    connectable: false,
                    focusable: false,
                    data: { node, ...(colour === undefined ? {} : { colour }), dim: lit !== null && !lit.has(node.id), lines: titled.wrapped.has(node.id) ? 2 : 1, scale },
                }
            }),
        [shown.nodes, settings.groups, lit, titled, scale],
    )
    const rfEdges = useMemo(
        (): KnowledgeRfEdge[] =>
            shown.edges.flatMap((edge) => {
                const source = byId.get(edge.source)
                const target = byId.get(edge.target)
                if (source === undefined || target === undefined) return []
                const isLit = lit !== null && (edge.source === hover || edge.target === hover)
                const state = lit === null ? "" : isLit ? " starci-knowledge-graph-edge--lit" : " starci-knowledge-graph-edge--dim"
                return [
                    {
                        id: `${edge.source}>${edge.target}`,
                        source: edge.source,
                        target: edge.target,
                        type: "floating",
                        className: `starci-knowledge-graph-edge${state}`,
                        selectable: false,
                        focusable: false,
                        data: { source, target, arrow: settings.showArrows },
                        ...(settings.showArrows ? { markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: "var(--_knowledge-graph-line)" } } : {}),
                    },
                ]
            }),
        [shown.edges, byId, lit, hover, settings.showArrows],
    )
    const open = useMemo(
        () =>
            (id: string): void => {
                const node = nodes.find((each) => each.id === id)
                if (node !== undefined) onOpen?.(node)
            },
        [nodes, onOpen],
    )
    const labelsHidden = !settings.showLabels || zoomHidden

    return (
        <div
            ref={anchor}
            className="starci-graph starci-knowledge-graph"
            role="region"
            aria-label={labels.graph}
            data-component="KnowledgeGraph"
            data-compact={compact ? "true" : "false"}
            data-grammar-in-pane={isInPane ? "true" : undefined}
            data-labels={labelsHidden ? "hidden" : "shown"}
        >
            <div className="starci-graph-canvas">
                <OpenContext.Provider value={open}>
                    <ReactFlow
                        nodes={rfNodes}
                        edges={rfEdges}
                        nodeTypes={NODE_TYPES}
                        edgeTypes={EDGE_TYPES}
                        defaultViewport={{ x: 0, y: 0, zoom: 1 }}
                        minZoom={MIN_ZOOM}
                        maxZoom={MAX_ZOOM}
                        nodesDraggable={false}
                        nodesConnectable={false}
                        nodesFocusable={false}
                        edgesFocusable={false}
                        elementsSelectable={false}
                        panOnDrag
                        zoomOnScroll
                        zoomOnPinch
                        zoomOnDoubleClick={false}
                        preventScrolling
                        // A move the canvas makes itself (the fit) carries no event.
                        onMoveStart={(event) => { if (event !== null) moved.current = true }}
                        onNodeClick={(_event, node) => open(node.id)}
                        onNodeMouseEnter={(_event, node) => setHover(node.id)}
                        onNodeMouseLeave={(_event, node) => setHover((now) => (now === node.id ? null : now))}
                        onPaneMouseLeave={() => setHover(null)}
                        proOptions={{ hideAttribution: true }}
                        colorMode={scheme}
                        {...(labels.minimap === undefined ? {} : { ariaLabelConfig: { "minimap.ariaLabel": labels.minimap } })}
                    >
                        <Background gap={22} size={1.4} color="var(--_graph-grid)" />
                        <FitOnLoad bounds={bounds} nodeKey={nodeKey} hasControls={!compact} least={compact ? FIT_MIN_ZOOM_COMPACT : arranged === undefined ? FIT_MIN_ZOOM : MIN_ZOOM} focus={focus} moved={moved} onFit={(fit) => { fitRef.current = fit }} />
                        <PaneSize onSize={onSize} />
                        <LabelZoom threshold={settings.labelZoom} onHidden={setZoomHidden} />
                        {compact ? null : <ZoomControls labels={labels} onZoom={() => { moved.current = true }} onFit={() => fitRef.current()} />}
                        {compact ? null : (
                            <Panel position="top-right">
                                <Popover
                                    label={labels.settings}
                                    placement="bottom"
                                    size="sm"
                                    trigger={<IconButton source={HeroAdjustmentsHorizontal} label={labels.settings} />}
                                >
                                    <div className="starci-knowledge-graph-settings">
                                        <SettingsPanel settings={settings} onChange={changeSettings} labels={labels} hasClusters={hasSeveralClusters(shown.nodes, shown.edges)} />
                                    </div>
                                </Popover>
                            </Panel>
                        )}
                        {compact ? null : <Overview nodes={shown.nodes} />}
                    </ReactFlow>
                </OpenContext.Provider>
            </div>
        </div>
    )
}

/**
 * Use when the notes of a vault and their links are drawn where the server placed them; not for steps: `FlowGraph`.
 *
 * EXT (graph) - `KnowledgeGraph` (0.64.46): the graph of a vault's notes and records on the xyflow canvas the step graphs use, each node drawn
 * EXACTLY at the box the server laid out (`x`, `y` its centre, `width` and `height` its size; the server keeps every box apart, the canvas never
 * lays out nor moves a node). A note is a small card (the surface, the hairline border, the md radius): the round 20 file IconTile, then the
 * title at text-sm on one line, cut with an ellipsis, whole in a Tooltip. A record is a soft success chip (database glyph, name), a file a
 * neutral soft chip (file glyph, name). The open note (`isCurrent`) wears the accent ring; `tone: "danger"` the danger soft pair; a colour group
 * of the settings tints a node with its soft pair. Links are 1.5px lines in the strong separator colour that start and end ON the node borders
 * (the floating rule, `knowledgeEdgeLine`), arrowed only with `showArrows`. Pointing at a node dims everything but it and its neighbours.
 *
 * Pan and zoom, the zoom buttons at the bottom start (in, out, fit), the overview map at the bottom end while something is out of view; the graph opens fitted and centred in its pane, and stays so while the pane settles;
 * nodes are never draggable (graph canvases are laid out by an algorithm). The settings (filters, colour groups, display,
 * forces: GraphView's own panel) open in a Popover from the settings button at the top end. The node size scales every card as one piece and pushes
 * apart the cards that would meet; the forces are only reported (`onSettingsChange`), the app asks the server for a new layout. `compact`: no settings, no map, no zoom buttons; the graph takes the whole canvas.
 */
export const KnowledgeGraph = (props: KnowledgeGraphProps): ReactElement => (
    <ReactFlowProvider>
        <Canvas {...props} />
    </ReactFlowProvider>
)
