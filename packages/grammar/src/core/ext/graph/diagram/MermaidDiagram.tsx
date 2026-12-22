"use client"

import { Background, EdgeLabelRenderer, Handle, Position, ReactFlow, ReactFlowProvider, useReactFlow, useStore, type Edge, type EdgeProps, type EdgeTypes, type Node, type NodeProps, type NodeTypes } from "@xyflow/react"
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode, type RefObject } from "react"
import { Alert, CodeBlock, Drawer, IconTile, Skeleton, Text } from "../../../index.js"
import { DiagramChipContext } from "../../../diagramChipContext.js"
import { TablerPencil } from "../../../leaf/Icon/tabler.js"
import type { NoChildren } from "../../../tier.js"
import type { FlowLayout, SizedNode } from "../layout.js"
import { measureLabel } from "../shared/canvas.js"
import { StepEdge } from "../shared/StepEdge.js"
import { edgeClassName } from "../shared/status.js"
import { ZoomButtons } from "../shared/zoom.js"
import { STYLE_RANK, dedupeRuns } from "../shared/overlap.js"
import { PHONE_LAYOUT_WIDTH } from "../shared/phone.js"
import type { StepEdgeData } from "../build.js"
import { branchesWithoutDecision, describeDiagram, edgeKind, kindsDrawn, needsKindLegend, neighbourhood, type DiagramEdge, type DiagramGraph, type DiagramNode, type EdgeKind, type MermaidTone, type ParsedDiagram, type SequenceModel, type SequenceRow } from "./model.js"
import { INSETS, LEAST_OPEN_ZOOM, betterTopDown, canvasHeight, insetsFor, isPhoneFrame, needsTopDown, openView, openZoom, type Box, type Insets } from "./open.js"
import { parseDiagram, renderSvg, svgNode } from "./mermaid.js"
import { layoutDiagram, metaLines } from "./graph.js"
import { layoutArchitecture } from "./architecture.js"
import { layoutSequence, type Rect, type SequenceLayout } from "./sequence.js"
import { resolveMermaidTheme } from "./theme.js"
import { LogoChip, brandColorOf, techNameOf, withTechIcons } from "./techIcons.js"
import { logoPaint, parseCssColor, type Rgb } from "./logoInk.js"

/** The least height of the canvas, kept by the loading, ready and error states alike: `sm` 16rem, `md` 24rem, `lg` 32rem. */
export type MermaidDiagramHeight = "sm" | "md" | "lg"

/** The words of the canvas, in the app's language. */
export interface MermaidDiagramLabels {
    readonly zoomIn: string
    readonly zoomOut: string
    readonly fit: string
    readonly reset: string
    /** How the text version names a state diagram's start and end marks. */
    readonly start: string
    readonly end: string
    /** How the text version joins the two ends of a link or a message ("Alice to Bob: hi"). */
    readonly to: string
    /**
     * The legend chip of a flowchart with two or more kinds of edge: a solid accent line with a filled head is a call (an HTTP request), a dashed line
     * with an open head a message through a queue, a dotted neutral one a service reaching its own store.
     */
    readonly calls: string
    readonly data: string
    readonly messages: string
    /** How a node marked "the learner edits here" (`class O edit`) is named to a screen reader, after its words. */
    readonly edit: string
    /** The name of each node kind of an architecture drawing: the drawer's kind line, and the tag a cache wears over its name ("cache"). */
    readonly client: string
    readonly service: string
    readonly database: string
    readonly cache: string
    readonly queue: string
    /** The names of the drawer's facts: the node's technology, its port, a store's tables and any other node's detail line. */
    readonly tech: string
    readonly port: string
    readonly tables: string
    readonly detail: string
    /** The close button of a node's drawer. */
    readonly close: string
}

export type { MermaidTone } from "./model.js"

/** One row of a diagram's legend: a short line in the tone and the words saying what that line is ("Read path"). */
export interface MermaidLegendItem {
    readonly tone: MermaidTone
    readonly label: string
}

export type MermaidDiagramProps = NoChildren & {
    /** The Mermaid text, as written in the article's fence (without the fence itself). */
    readonly source: string
    /** Names the diagram for assistive technology, e.g. "Request flow": the canvas region and the drawing take it. */
    readonly label: string
    /**
     * The least height of the canvas, kept by the loading, ready and error states alike so the page does not jump when the drawing arrives. A taller
     * drawing grows the canvas to hold it at its width fit, up to 45rem (35rem on a phone). The first view is always the whole drawing, contain-fitted
     * (at 100% or less) and centred, clear of the controls row; a flowchart or state diagram too wide to read across is laid out top-down when that opens it
     * larger, and a drawing that still opens under the readable zoom (0.85) is zoomed in by the reader. Default `sm`.
     */
    readonly height?: MermaidDiagramHeight
    /** The error title shown in the region when the source cannot be drawn; the source follows it as code. */
    readonly errorTitle?: string
    /** Accessible name of the source code block in the error state. Default: `${label} source`. */
    readonly sourceLabel?: string
    /** Unresolved source (STATE-8): the frame at its height with a Skeleton block, Mermaid not loaded, `aria-busy`. */
    readonly isLoading?: boolean
    /**
     * The tone of a flowchart node or a state, by its id (`{ B: "danger", C: "success" }`). The source may say the same with Mermaid's own
     * `class B danger` (a `classDef` is optional and its colours are ignored): either way the node is painted in the tone's soft pair and edge.
     */
    readonly tones?: Readonly<Record<string, MermaidTone>>
    /** The tone of a sequence diagram's message, by its place among the messages counted from 1 (`{ 5: "danger" }`): its line, head and words. */
    readonly messageTones?: Readonly<Record<number, MermaidTone>>
    /**
     * The tone of a flowchart's edge, by its place among the links counted from 1 (`{ 2: "info", 4: "accent" }`): its line, arrowhead and words. The
     * source may say the same with Mermaid's own edge ids: `A e1@--> B`, then `class e1 info`. The map wins.
     */
    readonly edgeTones?: Readonly<Record<number, MermaidTone>>
    /** What each edge tone means, drawn as a row under the drawing (above the caption): a short line in the tone and its words. */
    readonly legend?: ReadonlyArray<MermaidLegendItem>
    /**
     * What to draw for each icon name a node of the source names with Mermaid's own `R@{ icon: "redis" }` (the app passes small logo images): drawn
     * in a logo chip before the node's words, the node widened for it. A name neither this map nor `techIcons` has draws nothing and takes no room. The map
     * adds to the built-in tech logos (`techIcons`: `postgresql`, `redis`, `express`, `docker`, `database`, ...) and wins over one of the same name; an
     * icon of this map keeps its own colours, while a built-in logo takes its brand colour where that keeps 3:1 against its chip.
     */
    readonly icons?: Readonly<Record<string, ReactNode>>
    /** One line under the drawing, in the caption role, saying what to look at. */
    readonly caption?: string
    /** The canvas's words (zoom controls, the text version's start and end), English defaults. */
    readonly labels?: Partial<MermaidDiagramLabels>
}

const isProduction = (): boolean => typeof process !== "undefined" && process.env.NODE_ENV === "production"

const LABELS: MermaidDiagramLabels = {
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    fit: "Fit to frame",
    reset: "Reset view",
    start: "start",
    end: "end",
    to: "to",
    calls: "Calls",
    data: "Data",
    messages: "Messages",
    edit: "you edit this",
    client: "client",
    service: "service",
    database: "database",
    cache: "cache",
    queue: "queue",
    tech: "Tech",
    port: "Port",
    tables: "Tables",
    detail: "Details",
    close: "Close",
}

/** The reserved box of each height step. */
const RESERVED: Readonly<Record<MermaidDiagramHeight, number>> = { sm: 256, md: 384, lg: 512 }
const PAN_STEP = 48
/** The least zoom the architecture layout may open at in its frame; under it the drawing is laid out by ELK instead. */
const ROWS_LEAST_ZOOM = 0.8
const px = (n: number): `${number}px` => `${String(n)}px` as `${number}px`
/** The fit button: the whole drawing, clear of the controls row, down to `least` (the first view's own zoom when a very large drawing needs under 0.2). */
const fitOptions = (least: number, insets: Insets) => ({ padding: { top: px(insets.top), right: px(insets.right), bottom: px(insets.bottom), left: px(insets.left) }, minZoom: least, maxZoom: 1.5 }) as const

/* ---------------------------------------------------------------- sizes */

/** The width of one line of words at the canvas's label size (the measure the edge words use, without their padding). */
const textWidth = (text: string): number => Math.ceil((measureLabel(text).width - 20) * 1.06)

/* ---------------------------------------------------------------- the drawings */

interface ShapeData extends Record<string, unknown> {
    node: DiagramNode
    /** What the app draws for the node's icon, before its words. */
    icon?: ReactNode
    /** The fill of a built-in logo: its brand hex (`logoPaint`), else undefined, the node's ink (an app's own art, or no surface holds the hex). */
    logoColor?: string
    /** The logo's chip is the inverse plate: the brand colour would vanish on the plain chip (`logoPaint`). */
    logoPlate?: boolean
    /** The word of the node's kind in the app's language: the tag a cache wears over its name. */
    kindWord?: string
    /** A container that frames an architecture drawing (Docker on the learner's machine): dashed, no fill, its logo and name in its top corner. */
    frame?: boolean
    width: number
    height: number
    direction: "LR" | "TB"
}

/**
 * The hover focus of a graph (owner 2026-11-26): the node the reader points at or focuses, and the node whose description line is open. The canvas
 * dims what is not one edge from it; a node reports to it by pointer and keyboard alike.
 */
interface FocusApi {
    readonly opened: string | null
    readonly focus: (id: string | null) => void
    readonly press: (id: string) => void
    readonly close: () => void
    readonly describedBy: string
    readonly editWord: string
}

const FocusContext = createContext<FocusApi | null>(null)

/** The shapes a reader can point at and focus: every step and store, never a container, a start or end mark or a bar. */
const pointable = (node: DiagramNode): boolean => node.shape !== "container" && node.shape !== "start" && node.shape !== "end" && node.shape !== "bar"

/** What a node is called by its button: its words, its port and the edit mark, as the text version says it. */
const spokenName = (node: DiagramNode, editWord: string): string => `${node.label}${node.port === undefined ? "" : ` :${node.port}`}${node.edit === true ? ` (${editWord})` : ""}`

/** Whether a node has a drawer to open: an architecture node always (its kind, tech, port, tables), any other node only with a tooltip. */
const hasBrief = (node: DiagramNode): boolean => node.kind !== undefined || node.description !== undefined

type Drawn =
    | { readonly kind: "graph"; readonly graph: DiagramGraph; readonly layout: FlowLayout; readonly sizes: readonly SizedNode[]; readonly entry?: Box; readonly width: number; readonly height: number; readonly merged?: ReadonlySet<string> }
    | { readonly kind: "sequence"; readonly model: SequenceModel; readonly layout: SequenceLayout; readonly width: number; readonly height: number }
    | { readonly kind: "other"; readonly type: string; readonly svg: string; readonly width: number; readonly height: number; readonly isRead?: boolean }

/** Mermaid's names of the diagrams made of tables of words (entities, classes): a phone opens them at the readable zoom and pans. */
const TABLE_KINDS: ReadonlySet<string> = new Set(["er", "erDiagram", "class", "classDiagram"])

type Drawing = { readonly status: "loading" } | { readonly status: "ready"; readonly drawn: Drawn } | { readonly status: "error"; readonly message: string }

const handles = (direction: "LR" | "TB"): ReactElement[] => [
    <Handle key="in" id="in" type="target" isConnectable={false} position={direction === "LR" ? Position.Left : Position.Top} className="starci-graph-handle" />,
    <Handle key="out" id="out" type="source" isConnectable={false} position={direction === "LR" ? Position.Right : Position.Bottom} className="starci-graph-handle" />,
]

const toneProps = (tone: MermaidTone | undefined): Record<string, string> => (tone === undefined ? {} : { "data-tone": tone })

/** The depth of a store's elliptic cap: its lid and its base (the cylinder's room for it is `nodeSize` in graph.ts). */
const STORE_CAP = 12
/** The depth of a queue tube's end caps, left and right (the tube's room for them is `TUBE_ROOM` in graph.ts). */
const TUBE_CAP = 12

/** A node of a flowchart or a state diagram in its shape: the words centred, the shape drawn from the tokens. */
const ShapeNode = ({ data }: NodeProps<Node<ShapeData>>): ReactElement => {
    const { node, icon, logoColor, logoPlate, kindWord, width, height, direction } = data
    const focus = useContext(FocusContext)
    // A bar is the mark of a parallel: its words (a fork's "Song song") stand beside it, never in it.
    const text = node.label === "" ? null : <span className={node.shape === "bar" ? "starci-graph-diagram-bar-words" : "starci-graph-diagram-words"}>{node.label}</span>
    const hasIcon = icon !== undefined && icon !== null
    // An architecture node keeps its port on its muted second line (`metaLines`); any other node shows it as a pill beside its name.
    const portPill = node.port !== undefined && node.kind === undefined
    // One row: the logo in its chip before the words, the port pill and the edit chip after them; the text version names the node by its words.
    const row =
        !hasIcon && !portPill && node.edit !== true ? (
            text
        ) : (
            <span className="starci-graph-diagram-labelled">
                {hasIcon ? <LogoChip icon={icon} color={logoColor} plate={logoPlate === true} /> : null}
                {text}
                {portPill ? (
                    <span className="starci-graph-diagram-port" aria-hidden="true">
                        :{node.port}
                    </span>
                ) : null}
                {node.edit === true ? (
                    <span className="starci-graph-diagram-edit" data-grammar-mermaid-edit="true" aria-hidden="true">
                        <IconTile source={TablerPencil} tone="accent" size="item" />
                    </span>
                ) : null}
            </span>
        )
    // An architecture node (owner 2026-11-28): a cache's tag over the row, the name row, then its muted lines (port, tables) under it.
    const meta = metaLines(node)
    const words =
        node.kind === undefined ? (
            row
        ) : (
            <span className="starci-graph-diagram-stack">
                {node.kind === "cache" && kindWord !== undefined ? (
                    <span className="starci-graph-diagram-tag" aria-hidden="true">
                        {kindWord}
                    </span>
                ) : null}
                {row}
                {meta.length === 0 ? null : (
                    <span className="starci-graph-diagram-meta" aria-hidden="true">
                        {meta.join("\n")}
                    </span>
                )}
            </span>
        )
    // A step or store is a Tab stop: pointing at it or focusing it lights its neighbours; pressing it (click, Enter, Space) opens
    // its drawer.
    const interactive =
        focus === null || !pointable(node)
            ? {}
            : {
                  tabIndex: 0,
                  role: "button" as const,
                  "aria-label": spokenName(node, focus.editWord),
                  ...(hasBrief(node) ? { "aria-expanded": focus.opened === node.id, "aria-haspopup": "dialog" as const } : {}),
                  // The pointer reaches the canvas's own node handlers (onNodeMouseEnter, onNodeClick): they also give xyflow's node its pointer events.
                  onFocus: () => focus.focus(node.id),
                  onBlur: () => focus.focus(null),
                  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
                      if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault()
                          focus.press(node.id)
                      } else if (event.key === "Escape") focus.close()
                  },
              }
    const outline =
        node.shape === "diamond" ? (
            <svg className="starci-graph-diagram-outline" viewBox={`0 0 ${String(width)} ${String(height)}`} aria-hidden="true">
                <polygon points={`${String(width / 2)},1 ${String(width - 1)},${String(height / 2)} ${String(width / 2)},${String(height - 1)} 1,${String(height / 2)}`} />
            </svg>
        ) : node.shape === "cylinder" ? (
            // A store is a rounder cylinder than a service's box: deep elliptic caps (STORE_CAP), its top a tinted lid, so a database or a cache reads apart.
            <svg className="starci-graph-diagram-outline" viewBox={`0 0 ${String(width)} ${String(height)}`} aria-hidden="true">
                <path d={`M1 ${String(STORE_CAP)} A${String(width / 2 - 1)} ${String(STORE_CAP - 1)} 0 0 1 ${String(width - 1)} ${String(STORE_CAP)} V${String(height - STORE_CAP)} A${String(width / 2 - 1)} ${String(STORE_CAP - 1)} 0 0 1 1 ${String(height - STORE_CAP)} Z`} />
                <ellipse className="starci-graph-diagram-lid" cx={width / 2} cy={STORE_CAP} rx={width / 2 - 1} ry={STORE_CAP - 1} />
            </svg>
        ) : node.shape === "tube" ? (
            // A queue is a cylinder lying down (owner 2026-11-28): messages pass through it left to right, its right end the tinted lid.
            <svg className="starci-graph-diagram-outline" viewBox={`0 0 ${String(width)} ${String(height)}`} aria-hidden="true">
                <path d={`M${String(TUBE_CAP)} 1 H${String(width - TUBE_CAP)} A${String(TUBE_CAP - 1)} ${String(height / 2 - 1)} 0 0 1 ${String(width - TUBE_CAP)} ${String(height - 1)} H${String(TUBE_CAP)} A${String(TUBE_CAP - 1)} ${String(height / 2 - 1)} 0 0 1 ${String(TUBE_CAP)} 1 Z`} />
                <ellipse className="starci-graph-diagram-lid" cx={width - TUBE_CAP} cy={height / 2} rx={TUBE_CAP - 1} ry={height / 2 - 1} />
            </svg>
        ) : null
    return (
        <div
            className="starci-graph-diagram-node"
            data-shape={node.shape}
            data-kind={node.kind}
            data-direction={node.shape === "bar" ? direction : undefined}
            data-edit={node.edit === true ? "true" : undefined}
            {...toneProps(node.tone)}
            {...interactive}
            style={{ inlineSize: width, blockSize: height }}
        >
            {outline}
            {handles(direction)}
            {words}
        </div>
    )
}

/**
 * A subgraph or a composite state: a quiet tinted field, its name in its top corner. The frame of an architecture drawing (owner 2026-11-28: Docker on the
 * learner's machine) is a dashed line with no fill instead, its logo in its chip in the brand's colour and its name in the foreground, top left.
 */
const GroupNode = ({ data }: NodeProps<Node<ShapeData>>): ReactElement => (
    <div
        className="starci-graph-diagram-group"
        data-repeat={data.node.repeat === true ? "true" : undefined}
        data-frame={data.frame === true ? "true" : undefined}
        {...toneProps(data.node.tone)}
        style={{ inlineSize: data.width, blockSize: data.height }}
    >
        {handles(data.direction)}
        <span className="starci-graph-diagram-group-label">
            {data.icon === undefined || data.icon === null ? null : data.frame === true ? (
                <LogoChip icon={data.icon} color={data.logoColor} plate={data.logoPlate === true} />
            ) : (
                <span className="starci-graph-diagram-icon" aria-hidden="true" style={data.logoColor === undefined ? undefined : { color: data.logoColor }}>
                    {data.icon}
                </span>
            )}
            {data.node.label}
        </span>
    </div>
)

interface PartData extends Record<string, unknown> {
    label: string
    width: number
    height: number
    kind?: string
    tone?: MermaidTone
    sections?: readonly { readonly y: number; readonly label: string }[]
    actor?: boolean
}

/** A participant's header. */
const ParticipantNode = ({ data }: NodeProps<Node<PartData>>): ReactElement => (
    <div className="starci-graph-diagram-node starci-graph-diagram-participant" data-shape="box" data-actor={data.actor === true ? "true" : undefined} style={{ inlineSize: data.width, blockSize: data.height }}>
        <span className="starci-graph-diagram-words">{data.label}</span>
    </div>
)

/** A lifeline: a dashed muted line down from its header. */
const LifelineNode = ({ data }: NodeProps<Node<PartData>>): ReactElement => <div className="starci-graph-diagram-lifeline" style={{ blockSize: data.height }} />

/** The point of a lifeline a message leaves or reaches. */
const AnchorNode = (): ReactElement => (
    <div className="starci-graph-diagram-anchor">
        <Handle id="a" type="source" isConnectable={false} position={Position.Right} className="starci-graph-handle starci-graph-handle-center" />
        <Handle id="b" type="target" isConnectable={false} position={Position.Left} className="starci-graph-handle starci-graph-handle-center" />
    </div>
)

/** A note: a soft accent pill. */
const NoteNode = ({ data }: NodeProps<Node<PartData>>): ReactElement => (
    <div className="starci-graph-diagram-note" style={{ inlineSize: data.width, blockSize: data.height }}>
        <span className="starci-graph-diagram-words">{data.label}</span>
    </div>
)

/** A block (alt, loop, opt, par, ...): a tinted field round its rows, its kind and words in the corner, a dashed divider per section. */
const FieldNode = ({ data }: NodeProps<Node<PartData>>): ReactElement => (
    <div className="starci-graph-diagram-field" data-kind={data.kind} style={{ inlineSize: data.width, blockSize: data.height }}>
        {data.kind === "rect" ? null : (
            <span className="starci-graph-diagram-field-head">
                <span className="starci-graph-diagram-field-kind">{data.kind}</span>
                {data.label === "" ? null : <span className="starci-graph-diagram-field-label">{data.label}</span>}
            </span>
        )}
        {(data.sections ?? []).map((section) => (
            <span key={`${String(section.y)}-${section.label}`} className="starci-graph-diagram-field-section" style={{ insetBlockStart: section.y }}>
                {section.label === "" ? null : <span className="starci-graph-diagram-field-label">{section.label}</span>}
            </span>
        ))}
    </div>
)

/** Mermaid's own drawing of a kind the canvas does not lay out, as one node. */
const SvgNode = ({ data }: NodeProps<Node<PartData & { svg: string }>>): ReactElement => {
    const host = useRef<HTMLDivElement | null>(null)
    useEffect(() => {
        const placed = svgNode(data.svg)
        if (placed !== null) host.current?.replaceChildren(placed.node)
    }, [data.svg])
    return <div ref={host} className="starci-graph-diagram-svg" style={{ inlineSize: data.width, blockSize: data.height }} />
}

interface MessageData extends Record<string, unknown> {
    row: Extract<SequenceRow, { readonly kind: "message" }>
    x1: number
    x2: number
    y: number
    y2: number
    self: boolean
    text: Rect
    numbered: boolean
}

/** The arrowhead of every graph edge: 10 long, 10 across, open (StepEdge's), at the target only. */
const HEAD = 10

/** A message: a line between its two anchors (a reply dashed), its head, and its words over it; a self-message a loop to the right. */
const MessageEdge = ({ id, data }: EdgeProps<Edge<MessageData>>): ReactElement | null => {
    if (data === undefined) return null
    const { row, x1, x2, y, y2, self, text, numbered } = data
    const toward = self ? -1 : Math.sign(x2 - x1) || 1
    const endX = self ? x1 : x2
    const endY = self ? y2 : y
    const stop = row.head === "arrow" ? endX - toward * HEAD : endX
    const loopX = x1 + 36
    const path = self ? `M${String(x1)} ${String(y)}H${String(loopX - 8)}Q${String(loopX)} ${String(y)} ${String(loopX)} ${String(y + 8)}V${String(y2 - 8)}Q${String(loopX)} ${String(y2)} ${String(loopX - 8)} ${String(y2)}H${String(stop)}` : `M${String(x1)} ${String(y)}H${String(stop)}`
    const head =
        row.head === "arrow" ? (
            <path className="starci-graph-diagram-head" d={`M${String(endX)} ${String(endY)}L${String(endX - toward * HEAD)} ${String(endY - HEAD / 2)}L${String(endX - toward * HEAD)} ${String(endY + HEAD / 2)}Z`} />
        ) : row.head === "cross" ? (
            <path className="starci-graph-diagram-cross" d={`M${String(endX - 5)} ${String(endY - 5)}L${String(endX + 5)} ${String(endY + 5)}M${String(endX + 5)} ${String(endY - 5)}L${String(endX - 5)} ${String(endY + 5)}`} />
        ) : null
    return (
        <g className="starci-graph-diagram-message" data-reply={row.reply ? "true" : undefined} {...toneProps(row.tone)} data-message={row.index}>
            <path className="starci-graph-diagram-message-line" d={path} />
            {head}
            <EdgeLabelRenderer>
                <span
                    className="starci-graph-diagram-message-text"
                    data-edge={id}
                    data-self={self ? "true" : undefined}
                    {...toneProps(row.tone)}
                    style={{ transform: `translate(${String(text.x)}px, ${String(text.y)}px)`, minInlineSize: text.width }}
                >
                    {numbered ? <span className="starci-graph-diagram-message-number">{row.index}</span> : null}
                    {row.text}
                </span>
            </EdgeLabelRenderer>
        </g>
    )
}

const NODE_TYPES: NodeTypes = {
    "mermaid-shape": ShapeNode,
    "mermaid-group": GroupNode,
    "mermaid-participant": ParticipantNode,
    "mermaid-lifeline": LifelineNode,
    "mermaid-anchor": AnchorNode,
    "mermaid-note": NoteNode,
    "mermaid-field": FieldNode,
    "mermaid-svg": SvgNode,
}
const EDGE_TYPES: EdgeTypes = { step: StepEdge, "mermaid-message": MessageEdge }

const still = { draggable: false, connectable: false, selectable: false, focusable: false } as const

/** The nodes parents first: xyflow wants a container before the nodes inside it. */
const parentsFirst = (nodes: readonly DiagramNode[]): readonly DiagramNode[] => {
    const parent = new Map(nodes.flatMap((node) => (node.parentId === undefined ? [] : [[node.id, node.parentId] as const])))
    const depth = (id: string): number => {
        let n = 0
        for (let at = parent.get(id); at !== undefined && n < nodes.length; at = parent.get(at)) n += 1
        return n
    }
    return [...nodes].sort((a, b) => depth(a.id) - depth(b.id))
}

/** The node a graph's hover focus is on, with the nodes one edge away and the edges between them (`neighbourhood`). */
interface Lit {
    readonly id: string
    readonly nodes: ReadonlySet<string>
    readonly edges: ReadonlySet<string>
}

/** The arrowhead of each kind of flowchart edge: a call's is filled, a message's the open V, a store link's a small V. */
const HEADS: Readonly<Record<EdgeKind, "open" | "filled" | "small">> = { call: "filled", message: "open", data: "small" }

/** A loop's back edge and an author's dotted link are dashed (dashes mean something); every other edge is plain. */
const edgeStyle = (edge: DiagramEdge): "back" | "fallback" | "plain" => (edge.back === true ? "back" : edge.dashed ? "fallback" : "plain")

/**
 * The xyflow nodes and edges of a laid-out graph: shapes and containers where ELK put them, edges on ELK's routes with their words as pills. Every edge is
 * its own line (owner 2026-11-24: separate, coloured edges, no merge points): the layout gives each its own exit and entry, no route is cut back to
 * another's line, so no edge draws a junction dot and each keeps its arrowhead; a middle run in another's corridor still moves aside.
 */
const graphElements = (
    drawn: Extract<Drawn, { readonly kind: "graph" }>,
    icons: Readonly<Record<string, ReactNode>> | undefined,
    appIcons: Readonly<Record<string, ReactNode>> | undefined,
    paints: { readonly chip: Rgb | null; readonly plate: Rgb | null },
    focus: Lit | null,
    words: MermaidDiagramLabels,
): { readonly nodes: Node[]; readonly edges: Edge[] } => {
    const { graph, layout, sizes } = drawn
    const size = new Map(sizes.map((each) => [each.id, each] as const))
    // An architecture drawing (any node has a kind): its containers are frames, dashed with no fill.
    const architecture = graph.nodes.some((node) => node.kind !== undefined)
    const nodes = parentsFirst(graph.nodes).map((node): Node => {
        const box = layout.boxes[node.id]
        const own = size.get(node.id)
        const isGroup = node.shape === "container"
        const width = isGroup ? (box?.width ?? own?.width ?? 120) : (own?.width ?? 80)
        const height = isGroup ? (box?.height ?? own?.height ?? 40) : (own?.height ?? 40)
        const icon = node.icon === undefined ? undefined : icons?.[node.icon]
        // A built-in logo is always in its brand colour, on the inverse plate where the plain chip would lose it; the app's own art keeps its own colours.
        const paint = icon === undefined ? undefined : logoPaint(brandColorOf(node.icon, appIcons), paints.chip, paints.plate)
        const data: ShapeData = {
            node,
            ...(icon === undefined ? {} : { icon }),
            ...(paint === undefined ? {} : { logoColor: paint.color, logoPlate: paint.plate }),
            ...(node.kind === undefined ? {} : { kindWord: words[node.kind] }),
            ...(isGroup && (architecture || node.icon !== undefined) ? { frame: true } : {}),
            width,
            height,
            direction: graph.direction,
        }
        // While a node is pointed at, its neighbours stand out and every other step dims; a container stays as it is.
        const lit = focus === null || isGroup ? undefined : node.id === focus.id ? "starci-graph-diagram-focus" : focus.nodes.has(node.id) ? "starci-graph-diagram-near" : "starci-graph-diagram-dim"
        return {
            id: node.id,
            type: isGroup ? "mermaid-group" : "mermaid-shape",
            ...(lit === undefined ? {} : { className: lit }),
            position: layout.positions[node.id] ?? { x: 0, y: 0 },
            data,
            width,
            height,
            zIndex: isGroup ? 0 : 1,
            ...(node.parentId === undefined ? {} : { parentId: node.parentId }),
            ...still,
        }
    })
    // No two edges in one corridor (the routing law, rule 6), and none cut back to another's line: a middle run in a corridor moves aside.
    // The architecture layout's calls share their trunk and bar on purpose (the merge-bar rule): they are drawn as laid out.
    const merged = drawn.merged ?? new Set<string>()
    const once = dedupeRuns(
        graph.edges.flatMap((edge) => {
            const route = layout.routes[edge.id]
            return route === undefined || merged.has(edge.id) ? [] : [{ id: edge.id, points: route.points, rank: STYLE_RANK[edgeStyle(edge)] ?? 3 }]
        }),
        { join: false },
    )
    const edges = graph.edges.map((edge): Edge => {
        const style = edgeStyle(edge)
        const route = layout.routes[edge.id]
        const drawn = merged.has(edge.id) ? route : once.get(edge.id)
        const dimmed = focus !== null && !focus.edges.has(edge.id)
        // A flowchart's edge says what it carries (owner 2026-11-28): a call solid in the accent with a filled head, a message through a queue dashed with an
        // open head, a service reaching its own store dotted and neutral with a small head; a state's transition keeps the quiet line and the open V.
        const carried = graph.kind === "flowchart" ? edgeKind(edge, graph) : undefined
        const head = carried === undefined ? undefined : HEADS[carried]
        const data: StepEdgeData = {
            style,
            pill: edge.label,
            dangerPort: false,
            dimmed,
            route: route === undefined || drawn === undefined ? route : { ...route, points: drawn.points },
            joinStart: false,
            joinEnd: false,
            ...(edge.tone === undefined ? {} : { pillTone: edge.tone }),
            ...(head === undefined ? {} : { head }),
        }
        const kind = carried === undefined ? "" : ` starci-graph-diagram-edge--${carried}`
        const lit = focus === null ? "" : dimmed ? " starci-graph-edge--dimmed" : " starci-graph-diagram-edge--near"
        const className = `${edgeClassName(style)}${kind}${edge.thick ? " starci-graph-diagram-edge--thick" : ""}${edge.tone === undefined ? "" : ` starci-graph-diagram-edge--${edge.tone}`}${lit}`
        return { id: edge.id, source: edge.source, target: edge.target, type: "step", sourceHandle: "out", targetHandle: "in", className, zIndex: 2, data, ...still }
    })
    return { nodes, edges }
}

/** The xyflow nodes and edges of a laid-out sequence: headers, lifelines, a pair of anchors and an edge per message, notes and block fields. */
const sequenceElements = (drawn: Extract<Drawn, { readonly kind: "sequence" }>): { readonly nodes: Node[]; readonly edges: Edge[] } => {
    const { layout, model } = drawn
    const nodes: Node[] = []
    for (const field of layout.fields) {
        const data: PartData = { label: field.label, width: field.box.width, height: field.box.height, kind: field.kind, sections: field.sections.map((section) => ({ ...section, y: section.y - field.box.y })) }
        nodes.push({ id: `f${String(field.block)}`, type: "mermaid-field", position: { x: field.box.x, y: field.box.y }, data, width: field.box.width, height: field.box.height, zIndex: field.depth, ...still })
    }
    for (const participant of layout.participants) {
        nodes.push({ id: `l:${participant.id}`, type: "mermaid-lifeline", position: { x: participant.x, y: layout.lifelineTop }, data: { label: "", width: 1, height: layout.lifelineEnd - layout.lifelineTop }, width: 1, height: layout.lifelineEnd - layout.lifelineTop, zIndex: 4, ...still })
        nodes.push({ id: `p:${participant.id}`, type: "mermaid-participant", position: { x: participant.box.x, y: participant.box.y }, data: { label: participant.label, width: participant.box.width, height: participant.box.height, actor: participant.kind === "actor" }, width: participant.box.width, height: participant.box.height, zIndex: 6, ...still })
    }
    const edges: Edge[] = []
    for (const message of layout.messages) {
        const at = `m${String(message.row.index)}`
        nodes.push({ id: `${at}:a`, type: "mermaid-anchor", position: { x: message.x1, y: message.y }, data: {}, width: 1, height: 1, zIndex: 5, ...still })
        nodes.push({ id: `${at}:b`, type: "mermaid-anchor", position: { x: message.self ? message.x1 : message.x2, y: message.y2 }, data: {}, width: 1, height: 1, zIndex: 5, ...still })
        const data: MessageData = { row: message.row, x1: message.x1, x2: message.x2, y: message.y, y2: message.y2, self: message.self, text: message.text, numbered: model.numbered }
        edges.push({ id: at, source: `${at}:a`, target: `${at}:b`, sourceHandle: "a", targetHandle: "b", type: "mermaid-message", zIndex: 5, data, ...still })
    }
    layout.notes.forEach((note, index) => {
        nodes.push({ id: `n${String(index + 1)}`, type: "mermaid-note", position: { x: note.box.x, y: note.box.y }, data: { label: note.row.text, width: note.box.width, height: note.box.height }, width: note.box.width, height: note.box.height, zIndex: 6, ...still })
    })
    return { nodes, edges }
}

/* ---------------------------------------------------------------- the canvas */

/** The width of an element, followed as it changes. */
const useWidth = (target: RefObject<HTMLElement | null>): number | null => {
    const [width, setWidth] = useState<number | null>(null)
    useEffect(() => {
        const element = target.current
        if (element === null) return
        setWidth(element.getBoundingClientRect().width)
        if (typeof ResizeObserver === "undefined") return
        const observer = new ResizeObserver(([entry]) => {
            if (entry !== undefined) setWidth(entry.contentRect.width)
        })
        observer.observe(element)
        return () => {
            observer.disconnect()
        }
    }, [target])
    return width
}

/** The first view: the whole drawing, contain-fitted at 100% or less and centred, clear of the controls row (open.ts, the fit rule). */
const useOpenView = (drawing: Drawn) => {
    const flow = useReactFlow()
    const width = useStore((state) => state.width)
    const height = useStore((state) => state.height)
    return useCallback(() => {
        if (width === 0 || height === 0) return undefined
        const { x, y, zoom } = openView({ width, height }, drawing)
        return { x, y, zoom, set: () => void flow.setViewport({ x, y, zoom }) }
    }, [drawing, flow, height, width])
}

/** Opens the canvas on its first view once its frame is measured, and again when the frame's size changes. */
const OpenOnce = ({ drawing }: { readonly drawing: Drawn }): null => {
    const open = useOpenView(drawing)
    useEffect(() => {
        const view = open()
        if (view === undefined) return
        view.set()
        // The pan and zoom handler may not be ready on the first frame: set it once more.
        const later = setTimeout(view.set, 60)
        return () => {
            clearTimeout(later)
        }
    }, [open])
    return null
}

interface CanvasProps {
    readonly drawn: Drawn
    /** Every icon the drawing may name: the built-in logos with the app's own on top (`withTechIcons`). */
    readonly icons: Readonly<Record<string, ReactNode>> | undefined
    /** The app's own `icons` alone: a name it draws keeps the app's art in its own colours, never a brand colour. */
    readonly own: Readonly<Record<string, ReactNode>> | undefined
    readonly label: string
    readonly words: MermaidDiagramLabels
    readonly height: number
    /** The scheme of the scope the diagram stands in: xyflow names its root `light` or `dark`, a theme scope, so it must be the one around it. */
    readonly scheme: "light" | "dark"
    /** Bumped when the theme around the diagram changes: the logo chip's colour is read again. */
    readonly themeRevision: number
}

/** A colour the canvas cannot parse (a browser's own form) read through a 1px 2D canvas instead; null where there is no canvas (a test's DOM). */
const paintedColor = (css: string): Rgb | null => {
    const parsed = parseCssColor(css)
    if (parsed !== null) return parsed
    const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
    if (context === null) return null
    context.fillStyle = css
    context.fillRect(0, 0, 1, 1)
    const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data
    return [r, g, b]
}

/** The legend word of each edge kind. */
const legendWord = (kind: EdgeKind, words: MermaidDiagramLabels): string => (kind === "call" ? words.calls : kind === "message" ? words.messages : words.data)

/** Whether the drawing marks a node the learner edits, the legend's last mark. */
const hasEditMark = (graph: DiagramGraph): boolean => graph.nodes.some((node) => node.edit === true)

/** The most marks the legend's chip holds: a line each, they stand in the controls row the first view keeps clear. */
const CHIP_MARKS = 2

/** Whether the legend stands under the canvas: on a phone, and wherever its marks are taller than the controls row. */
const isLegendUnder = (graph: DiagramGraph, width: number): boolean => isPhoneFrame(width) || kindsDrawn(graph).length + (hasEditMark(graph) ? 1 : 0) > CHIP_MARKS

/**
 * The edge-kind legend of a flowchart that draws two or more kinds (calls, messages, data): a chip in the canvas's bottom right corner, clear of the drawing,
 * or a row under the canvas where the chip would cover the drawing (`isLegendUnder`). Each kind is its line and its head, as the drawing draws them.
 */
const KindLegend = ({ graph, words, isUnder = false }: { readonly graph: DiagramGraph; readonly words: MermaidDiagramLabels; readonly isUnder?: boolean }): ReactElement => (
    <ul className="starci-graph-diagram-kinds" data-grammar-mermaid-kinds="true" {...(isUnder ? { "data-under": "true" } : {})}>
        {kindsDrawn(graph).map((kind) => (
            <li key={kind} className="starci-graph-diagram-kind" data-kind={kind}>
                <svg width={24} height={10} viewBox="0 0 24 10" aria-hidden="true">
                    <path d="M1 5H20" />
                    <path className="starci-graph-diagram-kind-head" d={kind === "data" ? "M17 2.5L21 5L17 7.5" : kind === "call" ? "M16 1.5L23 5L16 8.5Z" : "M16 1.5L23 5L16 8.5"} />
                </svg>
                {legendWord(kind, words)}
            </li>
        ))}
        {/* The node the learner edits (`class O edit`), the third thing the drawing marks: its accent frame. */}
        {hasEditMark(graph) ? (
            <li className="starci-graph-diagram-kind" data-kind="edit">
                <span className="starci-graph-diagram-kind-edit" aria-hidden="true" />
                {words.edit}
            </li>
        ) : null}
    </ul>
)

/**
 * The drawer of a node (owner 2026-11-28: "diagram bấm vào mở drawer"): pressing a node (click, Enter, Space) opens Grammar's right `Drawer` with the
 * node's logo, its name as the title and its kind under it; then its brief (Mermaid's tooltip, `click O call note() "…"`), what it is and what it does
 * in this lesson, and its facts: the technology its logo names, its port, a store's tables or any other node's detail line. Pointing at a node only lights
 * it and its neighbours; the close button, Escape or a press outside closes the drawer and the focus goes back to the node.
 */
const NodeDrawer = ({ node, data, words, onClose }: { readonly node: DiagramNode | undefined; readonly data: ShapeData | undefined; readonly words: MermaidDiagramLabels; readonly onClose: () => void }): ReactElement => {
    const tech = techNameOf(node?.icon)
    const facts: readonly (readonly [string, string])[] =
        node === undefined
            ? []
            : [
                  ...(tech === undefined ? [] : [[words.tech, tech] as const]),
                  ...(node.port === undefined ? [] : [[words.port, `:${node.port}`] as const]),
                  ...(node.detail === undefined ? [] : [[node.kind === "database" || node.kind === "cache" ? words.tables : words.detail, node.detail.replace(/\n/gu, ", ")] as const]),
              ]
    const icon = data?.icon
    return (
        <Drawer
            isOpen={node !== undefined}
            onOpenChange={(isOpen) => {
                if (!isOpen) onClose()
            }}
            title={node?.label ?? ""}
            closeLabel={words.close}
            placement="right"
            {...(node?.kind === undefined ? {} : { description: words[node.kind] })}
            {...(icon === undefined || icon === null ? {} : { leading: <LogoChip icon={icon} color={data?.logoColor} plate={data?.logoPlate === true} /> })}
        >
            <div className="starci-graph-diagram-brief" data-grammar-mermaid-brief="true">
                {node?.description === undefined ? null : <p className="starci-graph-diagram-brief-text">{node.description}</p>}
                {facts.length === 0 ? null : (
                    <dl className="starci-graph-diagram-brief-facts">
                        {facts.map(([name, value]) => (
                            <div key={name} className="starci-graph-diagram-brief-fact">
                                <dt>{name}</dt>
                                <dd>{value}</dd>
                            </div>
                        ))}
                    </dl>
                )}
            </div>
        </Drawer>
    )
}

/** The canvas of a drawn diagram: xyflow with the graph's dot grid, panned by drag or touch and the arrow keys, zoomed by pinch, the controls or + and -. */
const Canvas = ({ drawn, icons, own, label, words, height, scheme, themeRevision }: CanvasProps): ReactElement => {
    const flow = useReactFlow()
    const open = useOpenView(drawn)
    const flowWidth = useStore((state) => state.width)
    const flowHeight = useStore((state) => state.height)
    // The reader may zoom out as far as the first view went, so a very large drawing still opens whole.
    const insets = insetsFor(flowWidth === 0 ? Number.POSITIVE_INFINITY : flowWidth)
    const least = flowWidth === 0 ? LEAST_OPEN_ZOOM : Math.min(LEAST_OPEN_ZOOM, openZoom({ width: flowWidth, height }, drawn, insets))
    // The colours of a logo chip and of the inverse plate in the theme in force, read from two probes: the surfaces every brand colour is judged
    // against (`logoPaint`).
    const probe = useRef<HTMLSpanElement | null>(null)
    const plateProbe = useRef<HTMLSpanElement | null>(null)
    const [paints, setPaints] = useState<{ readonly chip: Rgb | null; readonly plate: Rgb | null }>({ chip: null, plate: null })
    useLayoutEffect(() => {
        const read = (element: HTMLSpanElement | null): Rgb | null => (element === null ? null : paintedColor(getComputedStyle(element).backgroundColor))
        setPaints({ chip: read(probe.current), plate: read(plateProbe.current) })
    }, [scheme, themeRevision])
    // The hover focus: the node pointed at wins over the node focused by keyboard, which wins over the node whose description is open.
    const [hovered, setHovered] = useState<string | null>(null)
    const [focused, setFocused] = useState<string | null>(null)
    const [opened, setOpened] = useState<string | null>(null)
    const graph = drawn.kind === "graph" ? drawn.graph : null
    const active = graph === null ? null : (hovered ?? focused ?? opened)
    const lit = useMemo((): Lit | null => (graph === null || active === null ? null : { id: active, ...neighbourhood(graph, active) }), [active, graph])
    const pointableIds = useMemo(() => new Set(graph === null ? [] : graph.nodes.filter(pointable).map((node) => node.id)), [graph])
    const describedBy = `${useId().replace(/[^a-zA-Z0-9_-]/gu, "")}-description`
    // The drawer shows the node pressed open (owner 2026-11-28: "bấm vào mở drawer"); pointing or focusing only lights the neighbourhood.
    const briefNode = opened === null ? undefined : graph?.nodes.find((node) => node.id === opened && hasBrief(node))
    /** A node focused by Tab that stands outside the view is panned into it (the canvas never scrolls; the view moves). */
    const reveal = useCallback(
        (id: string) => {
            const node = flow.getInternalNode(id)
            if (node === undefined || flowWidth === 0) return
            const view = flow.getViewport()
            const { x, y } = node.internals.positionAbsolute
            const width = node.measured.width ?? 0
            const tall = node.measured.height ?? 0
            const left = x * view.zoom + view.x
            const top = y * view.zoom + view.y
            const room = insetsFor(flowWidth)
            // A row along the top or the bottom holds the controls or the legend: a node under either is not in view.
            const inside = left >= 0 && top >= room.top - INSETS.top && left + width * view.zoom <= flowWidth && top + tall * view.zoom <= flowHeight - room.bottom
            if (!inside) void flow.setCenter(x + width / 2, y + tall / 2, { zoom: view.zoom })
        },
        [drawn, flow, flowHeight, flowWidth],
    )
    const focusApi = useMemo(
        (): FocusApi => ({
            opened,
            focus: (id) => {
                setFocused(id)
                if (id !== null) reveal(id)
            },
            press: (id) => setOpened((now) => {
                const node = graph?.nodes.find((each) => each.id === id)
                return now === id || node === undefined || !hasBrief(node) ? null : id
            }),
            close: () => setOpened(null),
            describedBy,
            editWord: words.edit,
        }),
        [describedBy, graph, opened, reveal, words.edit],
    )
    const elements = useMemo(() => {
        if (drawn.kind === "graph") return graphElements(drawn, icons, own, paints, lit, words)
        if (drawn.kind === "sequence") return sequenceElements(drawn)
        const data = { label: "", width: drawn.width, height: drawn.height, svg: drawn.svg }
        return { nodes: [{ id: "drawing", type: "mermaid-svg", position: { x: 0, y: 0 }, data, width: drawn.width, height: drawn.height, ...still }], edges: [] }
    }, [drawn, icons, lit, own, paints, words])
    // The brief's logo is the node's own chip, painted as on the canvas.
    const briefData = briefNode === undefined ? undefined : (elements.nodes.find((node) => node.id === briefNode.id)?.data as ShapeData | undefined)
    const reset = (): void => open()?.set()
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
        if (event.target !== event.currentTarget) return
        const moves: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [PAN_STEP, 0], ArrowRight: [-PAN_STEP, 0], ArrowUp: [0, PAN_STEP], ArrowDown: [0, -PAN_STEP] }
        const by = moves[event.key]
        if (by !== undefined) {
            event.preventDefault()
            const view = flow.getViewport()
            void flow.setViewport({ ...view, x: view.x + by[0], y: view.y + by[1] })
        } else if (event.key === "+" || event.key === "=") {
            event.preventDefault()
            void flow.zoomIn()
        } else if (event.key === "-") {
            event.preventDefault()
            void flow.zoomOut()
        } else if (event.key === "0") {
            event.preventDefault()
            reset()
        } else if (event.key === "Escape") setOpened(null)
    }
    // A graph's steps are Tab stops inside the drawing, so it is a named group; a sequence or Mermaid's own SVG stays one image.
    const drawingRole = graph === null ? "img" : "group"
    return (
        <div
            className="starci-graph starci-graph-diagram-canvas"
            data-grammar-mermaid-canvas="true"
            data-focusing={lit === null ? undefined : "true"}
            role="region"
            aria-label={label}
            tabIndex={0}
            onKeyDown={onKeyDown}
            style={{ blockSize: height }}
        >
            <span ref={probe} className="starci-graph-diagram-probe" aria-hidden="true" />
            <span ref={plateProbe} className="starci-graph-diagram-probe" data-logo-fill="plate" aria-hidden="true" />
            <div className="starci-graph-canvas" role={drawingRole} aria-label={label}>
                <DiagramChipContext.Provider value={true}>
                <FocusContext.Provider value={graph === null ? null : focusApi}>
                    <ReactFlow
                        nodes={elements.nodes}
                        edges={elements.edges}
                        nodeTypes={NODE_TYPES}
                        edgeTypes={EDGE_TYPES}
                        defaultViewport={{ x: INSETS.left, y: INSETS.top, zoom: 1 }}
                        minZoom={least}
                        maxZoom={3}
                        nodesDraggable={false}
                        nodesConnectable={false}
                        nodesFocusable={false}
                        edgesFocusable={false}
                        elementsSelectable={false}
                        disableKeyboardA11y
                        panOnDrag
                        zoomOnPinch
                        zoomOnScroll={false}
                        panOnScroll={false}
                        preventScrolling={false}
                        zoomOnDoubleClick
                        {...(graph === null
                            ? {}
                            : {
                                  // Only a step or store is pointed at; a container under the pointer leaves the focus as it is.
                                  onNodeMouseEnter: (_event: unknown, node: Node) => {
                                      if (pointableIds.has(node.id)) setHovered(node.id)
                                  },
                                  onNodeMouseLeave: (_event: unknown, node: Node) => {
                                      if (pointableIds.has(node.id)) setHovered(null)
                                  },
                                  onNodeClick: (_event: unknown, node: Node) => {
                                      if (pointableIds.has(node.id)) focusApi.press(node.id)
                                  },
                              })}
                        colorMode={scheme}
                        proOptions={{ hideAttribution: true }}
                    >
                        <Background gap={22} size={1.4} color="var(--_graph-grid)" />
                        <OpenOnce drawing={drawn} />
                    </ReactFlow>
                </FocusContext.Provider>
                </DiagramChipContext.Provider>
            </div>
            {graph === null ? null : <NodeDrawer node={briefNode} data={briefData} words={words} onClose={() => setOpened(null)} />}
            <div className="starci-graph-diagram-controls">
                <ZoomButtons
                    words={{ zoomIn: words.zoomIn, zoomOut: words.zoomOut, fit: words.fit }}
                    onZoomIn={() => void flow.zoomIn()}
                    onZoomOut={() => void flow.zoomOut()}
                    onFit={() => void flow.fitView(fitOptions(least, insets))}
                    reset={{ label: words.reset, onPress: reset }}
                />
            </div>
            {graph !== null && needsKindLegend(graph) && !isLegendUnder(graph, flowWidth) ? <KindLegend graph={graph} words={words} /> : null}
        </div>
    )
}

/** The text version of a drawing, for a screen reader: the nodes and links of a graph, the messages of a sequence in order. */
const TextVersion = ({ drawn, words }: { readonly drawn: Drawn; readonly words: MermaidDiagramLabels }): ReactElement | null => {
    if (drawn.kind === "other") return null
    const named: DiagramGraph | SequenceModel =
        drawn.kind === "graph"
            ? { ...drawn.graph, nodes: drawn.graph.nodes.map((node) => (node.shape === "start" ? { ...node, label: words.start } : node.shape === "end" ? { ...node, label: words.end } : node)) }
            : drawn.model
    const { items, links } = describeDiagram(named, words.to, words.edit)
    return (
        <div className="starci-core-visually-hidden" data-grammar-mermaid-text="true">
            {drawn.kind === "sequence" ? (
                <ol>{items.map((item, index) => <li key={`${String(index)}-${item}`}>{item}</li>)}</ol>
            ) : (
                <>
                    <ul>{items.map((item, index) => <li key={`${String(index)}-${item}`}>{item}</li>)}</ul>
                    <ul>{links.map((link, index) => <li key={`${String(index)}-${link}`}>{link}</li>)}</ul>
                </>
            )}
        </div>
    )
}

/** Re-renders Mermaid's own SVG when the theme changes: the root's attributes, the page's mode class or the system scheme. */
const useThemeRevision = (anchor: RefObject<HTMLElement | null>): number => {
    const [revision, setRevision] = useState(0)
    useEffect(() => {
        const root = anchor.current?.closest(".grammar-common-root") ?? null
        const bump = (): void => setRevision((value) => value + 1)
        const scheme = window.matchMedia("(prefers-color-scheme: dark)")
        scheme.addEventListener("change", bump)
        const observer = root === null ? null : new MutationObserver(bump)
        if (root !== null) observer?.observe(root, { attributes: true, attributeFilter: ["data-grammar-family", "style", "class"] })
        const page = new MutationObserver(bump)
        page.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "style", "class"] })
        return () => {
            scheme.removeEventListener("change", bump)
            observer?.disconnect()
            page.disconnect()
        }
    }, [anchor])
    return revision
}

/** The legend under the drawing: one row of tones, each a short line in its tone (the graph ext's legend look) and the app's words. */
const DiagramLegend = ({ items }: { readonly items: ReadonlyArray<MermaidLegendItem> }): ReactElement => (
    <ul className="starci-graph-legend starci-graph-diagram-legend starci-type-caption" data-grammar-mermaid-legend="true">
        {items.map((item) => (
            <li key={`${item.tone}-${item.label}`} className="starci-graph-legend-item">
                <span className="starci-graph-legend-edge starci-graph-diagram-legend-line" data-tone={item.tone} aria-hidden="true">
                    <svg width={28} height={8} viewBox="0 0 28 8">
                        <path d="M1 4H27" />
                    </svg>
                </span>
                <Text role="caption">{item.label}</Text>
            </li>
        ))}
    </ul>
)

/** The icon names a node may keep: the ones the app draws something for. */
const keepIcons = (given: ParsedDiagram, iconNames: ReadonlySet<string>): ParsedDiagram => {
    if (given.kind !== "flowchart" && given.kind !== "state") return given
    // An icon the app draws nothing for takes no room: the node is sized for its words alone.
    return { ...given, nodes: given.nodes.map((node) => (node.icon === undefined || iconNames.has(node.icon) ? node : (({ icon: _dropped, ...rest }) => rest)(node))) }
}

/** Lays a parsed diagram out: ELK for a graph, the sequence layout for a sequence, Mermaid's SVG for any other kind. */
const draw = async (given: ParsedDiagram, source: string, id: string, anchor: HTMLElement, isPhone: boolean, iconNames: ReadonlySet<string>): Promise<Drawn> => {
    const known = keepIcons(given, iconNames)
    // On a phone a flowchart or a state diagram is laid out top-down, so it fits the width (the routing law, rule 4).
    const parsed: ParsedDiagram = isPhone && (known.kind === "flowchart" || known.kind === "state") ? { ...known, direction: "TB" } : known
    if (parsed.kind === "flowchart" || parsed.kind === "state") {
        const frameWidth = anchor.getBoundingClientRect().width
        // A lesson's system (a hub calling services, each over its own stores) is drawn by rows, the Essentials canvas's way, when it opens at a readable
        // size in its frame; on a phone, or too wide for the frame, ELK lays it out like any other graph.
        const rows = isPhone || parsed.kind !== "flowchart" ? undefined : layoutArchitecture(parsed, textWidth, measureLabel)
        if (rows !== undefined && rows.width * ROWS_LEAST_ZOOM <= frameWidth) return { kind: "graph", ...rows }
        const across = await layoutDiagram(parsed, textWidth, measureLabel)
        if (parsed.direction !== "LR" || !needsTopDown(frameWidth, across)) return { kind: "graph", ...across }
        // A graph too wide to read across its frame is laid out top-down when that opens it larger, whole either way (the fit rule, rule 3).
        const down = await layoutDiagram({ ...parsed, direction: "TB" }, textWidth, measureLabel)
        return { kind: "graph", ...(betterTopDown(frameWidth, across, down) ? down : across) }
    }
    if (parsed.kind === "sequence") {
        const layout = layoutSequence(parsed, textWidth)
        return { kind: "sequence", model: parsed, layout, width: layout.width, height: layout.height }
    }
    const svg = await renderSvg(id, source, resolveMermaidTheme(anchor))
    const placed = svgNode(svg)
    if (placed === null) throw new Error("not an svg")
    const type = "type" in parsed ? parsed.type : "diagram"
    return { kind: "other", type, svg, width: placed.width, height: placed.height, isRead: TABLE_KINDS.has(type) }
}

/**
 * A Mermaid diagram on the graph ext's canvas (owner 2026-11-23): the author writes Mermaid, Mermaid's own parser reads it, and the Grammar draws it on
 * xyflow with the graph's dot grid, pan and zoom, fit and reset, its nodes, edges, arrowheads and fonts. A flowchart and a state diagram are laid out by
 * ELK (layered, few crossings; `[(db)]` a cylinder, a subgraph or a composite state a container); a sequence is laid out row by row (headers, dashed
 * lifelines, a message an edge between two anchors on their lifelines, notes as soft pills, alt/loop/opt as tinted fields); any other kind (gantt, pie,
 * journey, ...) is Mermaid's own SVG in the Grammar's diagram theme, as one node of the same canvas. Every edge of a flowchart is its own line: two edges
 * never leave or enter a node at one point and never share a stretch, so no junction dot is drawn and each keeps its arrowhead. Tones paint a node
 * (`tones`, `class B danger`), a message (`messageTones`) or an edge (`edgeTones`, or `A r1@--> B` then `class r1 info`); `legend` says under the canvas
 * what each edge tone means; a node's `R@{ icon: "name" }` draws `icons[name]` (a built-in logo always in its brand colour, on the inverse plate where
 * its chip would lose it) in a logo chip before its words. `class O edit` marks the node the learner edits with a pencil chip.
 *
 * An architecture drawing (owner 2026-11-28, one concept for every one: a flowchart where some node names its technology with `X@{ icon }` or its kind
 * with `class X queue`) draws five node kinds, one shape each (`archKindOf`): a client a pill, a service a rounded box with its framework's logo, a
 * database an upright cylinder, a cache a cylinder in its own tint with a "cache" tag, a queue a horizontal tube; each its name over a muted line, its
 * port and its tables (`Order Service<br>:4001`). Its frame (the subgraph) is a dashed line with no fill, its logo and name top left. Its edges are three
 * kinds, each with an arrowhead (`edgeKind`): an HTTP call solid in the accent with a filled head (`1 POST /emails`), a message through a queue dashed
 * with an open head (`order.paid`), a service reaching its own store dotted with a small head; a legend chip in the canvas corner names the kinds drawn.
 * Other flowcharts keep their calls (solid accent) and data (`-.->`, dashed neutral) and a service's port as a muted pill (`O[orders :4001]`).
 *
 * Pointing at or focusing a step lights it, its neighbours and their edges and dims the rest, and pressing it opens its drawer (`NodeDrawer`: name, kind, its
 * Mermaid tooltip `click O call note() "..."`, its tech, port and tables); pressing it keeps the card open. Loading keeps the canvas box with a Skeleton; a
 * source Mermaid refuses is an error inside the same region, the title then the source as code. A visually hidden text version (the nodes and links, or
 * the messages in order) follows the canvas. Import `@starci/grammar/core/ext/graph.css` once.
 * Contract: overflow OVERFLOW-4; loading and failure keep the anatomy STATE-8.
 */
export const MermaidDiagram = ({ source, label, height = "sm", errorTitle = "This diagram could not be drawn.", sourceLabel, isLoading = false, tones, messageTones, edgeTones, legend, icons, caption, labels }: MermaidDiagramProps): ReactElement => {
    const frame = useRef<HTMLElement | null>(null)
    const [drawing, setDrawing] = useState<Drawing>({ status: "loading" })
    const [needsTheme, setNeedsTheme] = useState(false)
    const [scheme, setScheme] = useState<"light" | "dark">("light")
    const themeRevision = useThemeRevision(frame)
    // Only Mermaid's own SVG is drawn again for a theme change; the canvas reads the tokens and only follows the scheme.
    const revision = needsTheme ? themeRevision : 0
    useEffect(() => {
        if (frame.current !== null) setScheme(resolveMermaidTheme(frame.current).darkMode ? "dark" : "light")
    }, [themeRevision])
    const width = useWidth(frame)
    // The layout waits for the frame's width: a phone lays a graph out top-down.
    const isPhone = width === null ? null : width < PHONE_LAYOUT_WIDTH
    // The words are read by value too: an inline `labels` object passed each render builds the canvas's elements again only when a word changed.
    const labelKey = JSON.stringify(labels ?? {})
    const words = useMemo((): MermaidDiagramLabels => ({ ...LABELS, ...(JSON.parse(labelKey) as Partial<MermaidDiagramLabels>) }), [labelKey])
    const id = `grammar-mermaid-${useId().replace(/[^a-zA-Z0-9_-]/gu, "")}`
    // The tones and the icon names are read by value: an inline object passed each render redraws nothing unless what it says changed.
    const iconMap = useMemo(() => withTechIcons(icons), [icons])
    const iconNames = Object.keys(iconMap).sort()
    const toneKey = JSON.stringify([tones ?? null, messageTones ?? null, edgeTones ?? null, iconNames])
    const toned = useRef({ tones, messageTones, edgeTones, iconNames, label })
    toned.current = { tones, messageTones, edgeTones, iconNames, label }

    useEffect(() => {
        if (isLoading || frame.current === null || isPhone === null) return
        let isCurrent = true
        const anchor = frame.current
        setDrawing({ status: "loading" })
        parseDiagram(source, toned.current.tones, toned.current.messageTones, toned.current.edgeTones)
            .then((parsed) => {
                if (isCurrent) setNeedsTheme(parsed.kind === "other")
                if (parsed.kind === "flowchart" && !isProduction())
                    for (const node of branchesWithoutDecision(parsed))
                        globalThis.console.warn(`@starci/grammar/core/ext/graph: MermaidDiagram "${toned.current.label}": node "${node}" branches without a decision; a branch is an if/else, so write the condition as a decision node {…?} with one labelled edge per answer (yes / no), or drop the words of edges that are all taken.`)
                return draw(parsed, source, `${id}-${String(revision)}`, anchor, isPhone, new Set(toned.current.iconNames))
            })
            .then(
                (drawn) => {
                    if (isCurrent) setDrawing({ status: "ready", drawn })
                },
                (error: unknown) => {
                    if (isCurrent) setDrawing({ status: "error", message: error instanceof Error ? error.message : String(error) })
                },
            )
        return () => {
            isCurrent = false
        }
    }, [id, isLoading, isPhone, revision, source, toneKey])

    const state = isLoading ? "loading" : drawing.status
    const reserved = RESERVED[height]
    const ready = state === "ready" && drawing.status === "ready" ? drawing.drawn : undefined
    const canvas = ready === undefined || width === null ? reserved : canvasHeight(width, ready, reserved)
    return (
        <figure
            ref={frame}
            className="starci-graph-diagram"
            data-component="MermaidDiagram"
            data-contract={state === "ready" ? "OVERFLOW-4" : "OVERFLOW-4 STATE-8"}
            data-grammar-mermaid-height={height}
            data-grammar-mermaid-state={state}
            {...(ready === undefined ? {} : { "data-grammar-mermaid-kind": ready.kind === "graph" ? ready.graph.kind : ready.kind })}
            data-tier="frame"
            {...(state === "loading" ? { "aria-busy": true, "data-loading": "true" } : {})}
        >
            {state === "error" ? (
                <div className="starci-graph-diagram-error" data-grammar-mermaid-error="true" style={{ minBlockSize: reserved }}>
                    <Alert tone="negative" title={errorTitle} />
                    <CodeBlock language="mermaid" label={sourceLabel ?? `${label} source`} code={source} lineNumbers={false} />
                </div>
            ) : ready === undefined ? (
                <div className="starci-graph-diagram-loading" data-grammar-mermaid-canvas="true" style={{ blockSize: reserved }}>
                    <Skeleton shape="rect" />
                </div>
            ) : (
                <ReactFlowProvider>
                    <Canvas drawn={ready} icons={iconMap} own={icons} label={label} words={words} height={canvas} scheme={scheme} themeRevision={themeRevision} />
                </ReactFlowProvider>
            )}
            {ready === undefined ? null : <TextVersion drawn={ready} words={words} />}
            {ready?.kind === "graph" && width !== null && needsKindLegend(ready.graph) && isLegendUnder(ready.graph, width) ? <KindLegend graph={ready.graph} words={words} isUnder /> : null}
            {legend === undefined || legend.length === 0 ? null : <DiagramLegend items={legend} />}
            {caption === undefined ? null : <figcaption className="starci-graph-diagram-caption">{caption}</figcaption>}
        </figure>
    )
}
