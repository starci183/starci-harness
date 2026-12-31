"use client"

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactElement } from "react"
import { Button, Disclosure, IconButton, SearchField, Slider, Switch } from "../../../index.js"
import { HeroAdjustmentsHorizontal, HeroArrowsPointingOut, HeroMinus, HeroPlus } from "../../../leaf/Icon/heroicons.js"
import {
    GRAPH_VIEW_COLOURS,
    GRAPH_VIEW_DEFAULT_SETTINGS,
    GRAPH_VIEW_LABEL,
    edgeLine,
    groupColourOf,
    hasSeveralClusters,
    visibleGraph,
    type GraphViewBounds,
    type GraphViewColour,
    type GraphViewEdge,
    type GraphViewNode,
    type GraphViewSettings,
} from "./model.js"

/** Every word of the graph view, in the app's language. */
export type GraphViewLabels = {
    /** The canvas's accessible name ("Đồ thị ghi chú"). */
    readonly graph: string
    readonly zoomIn: string
    readonly zoomOut: string
    readonly fit: string
    /** The settings button and the panel's name ("Cài đặt đồ thị"). */
    readonly settings: string
    /** The four section titles: "Lọc", "Nhóm màu", "Hiển thị", "Lực". */
    readonly filters: string
    readonly groups: string
    readonly display: string
    readonly forces: string
    readonly search: string
    readonly showRecords: string
    readonly showFiles: string
    readonly showOrphans: string
    readonly tagFilter: string
    /** A group's query field ("Truy vấn: path:, tag: hoặc từ"). */
    readonly groupQuery: string
    readonly addGroup: string
    readonly removeGroup: string
    /** The name of each colour ("Tím", "Xanh"). */
    readonly colours: Readonly<Record<GraphViewColour, string>>
    readonly showLabels: string
    readonly showArrows: string
    readonly nodeSize: string
    /** The label zoom threshold; without it the slider is not drawn. */
    readonly labelZoom?: string
    readonly repel: string
    readonly linkDistance: string
    readonly centre: string
}

export type GraphViewProps = {
    readonly nodes: readonly GraphViewNode[]
    readonly edges: readonly GraphViewEdge[]
    /** The box of the laid-out graph: fitted into the canvas on load and by the fit button. */
    readonly bounds: GraphViewBounds
    readonly labels: GraphViewLabels
    /** The settings, controlled; with `onSettingsChange`. Without them the view keeps its own, from the defaults. */
    readonly settings?: GraphViewSettings
    /** Every change of the panel. The view draws `nodeSize` itself; a change of a force is the app's to answer: it asks the server for a new layout. */
    readonly onSettingsChange?: (settings: GraphViewSettings) => void
    /** A node was pressed (a click, or Enter on the focused node). */
    readonly onOpen?: (node: GraphViewNode) => void
    /** The small local graph of a side panel: a fixed small height, no settings panel, the fit button alone. */
    readonly compact?: boolean
}

type View = { readonly x: number; readonly y: number; readonly k: number }
type Point = { readonly x: number; readonly y: number }

const MIN_ZOOM = 0.05
const MAX_ZOOM = 6
const FIT_MARGIN = 0.92
const DRAG_SLOP = 3
const ARROW_GAP = 1.5
const DOUBLE_PRESS_MS = 250

const clampZoom = (k: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k))

/** The view that puts `bounds` in the middle of a canvas of `size`, as large as fits (at most 2x). */
const fitView = (bounds: GraphViewBounds, size: { readonly width: number; readonly height: number }): View => {
    const width = Math.max(bounds.width, 1)
    const height = Math.max(bounds.height, 1)
    const k = clampZoom(Math.min(2, (size.width / width) * FIT_MARGIN, (size.height / height) * FIT_MARGIN))
    return { k, x: size.width / 2 - (bounds.left + width / 2) * k, y: size.height / 2 - (bounds.top + height / 2) * k }
}

const zoomAbout = (view: View, factor: number, at: Point): View => {
    const k = clampZoom(view.k * factor)
    const ratio = k / view.k
    return { k, x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio }
}

type Gesture = {
    readonly down: Map<number, Point>
    pinch: number | null
    moved: boolean
    /** The node under the first pointer, when the gesture drags a node. */
    node: string | null
    /** Where the dragged node's centre sat from the pointer, in graph units. */
    offset: Point
}

type SliderRowProps = { readonly label: string; readonly value: number; readonly min: number; readonly max: number; readonly step: number; readonly onChange: (value: number) => void }
const SliderRow = ({ label, value, min, max, step, onChange }: SliderRowProps) => (
    <Slider label={label} value={value} minValue={min} maxValue={max} step={step} formatOptions={{ maximumFractionDigits: 2 }} onValueChange={(next) => onChange(typeof next === "number" ? next : (next[0] ?? value))} />
)

const SwitchRow = ({ label, isSelected, onChange }: { readonly label: string; readonly isSelected: boolean; readonly onChange: (isSelected: boolean) => void }) => (
    <div className="starci-graph-view-switch">
        <span aria-hidden="true">{label}</span>
        <Switch label={label} isLabelHidden kind="compact" isSelected={isSelected} onSelectedChange={onChange} />
    </div>
)

type PanelProps = { readonly settings: GraphViewSettings; readonly onChange: (next: GraphViewSettings) => void; readonly labels: GraphViewLabels; /** The drawn graph is in two or more clusters: the centre force is offered. */ readonly hasClusters: boolean }

/** The settings: filters, colour groups, display and forces, each a section that folds (GraphView's floating panel, KnowledgeGraph's popover). */
export const SettingsPanel = ({ settings, onChange, labels, hasClusters }: PanelProps) => {
    const set = <K extends keyof GraphViewSettings>(key: K, value: GraphViewSettings[K]): void => onChange({ ...settings, [key]: value })
    const base = useId()
    const setGroup = (index: number, patch: Partial<GraphViewSettings["groups"][number]>): void =>
        set("groups", settings.groups.map((group, at) => (at === index ? { ...group, ...patch } : group)))
    return (
        <div className="starci-graph-view-settings-body">
            <Disclosure
                title={labels.filters}
                defaultExpanded
                kind="quiet"
                body={
                    <div className="starci-graph-view-section">
                        <SearchField label={labels.search} isLabelHidden placeholder={labels.search} value={settings.search} onValueChange={(value) => set("search", value)} />
                        <SearchField label={labels.tagFilter} isLabelHidden placeholder={labels.tagFilter} value={settings.tagFilter} onValueChange={(value) => set("tagFilter", value)} />
                        <SwitchRow label={labels.showRecords} isSelected={settings.showRecords} onChange={(value) => set("showRecords", value)} />
                        <SwitchRow label={labels.showFiles} isSelected={settings.showFiles} onChange={(value) => set("showFiles", value)} />
                        <SwitchRow label={labels.showOrphans} isSelected={settings.showOrphans} onChange={(value) => set("showOrphans", value)} />
                    </div>
                }
            />
            <Disclosure
                title={labels.groups}
                kind="quiet"
                body={
                    <div className="starci-graph-view-section">
                        {settings.groups.map((group, index) => (
                            <div key={index} className="starci-graph-view-group">
                                <SearchField label={labels.groupQuery} isLabelHidden placeholder={labels.groupQuery} value={group.query} onValueChange={(value) => setGroup(index, { query: value })} />
                                <div className="starci-graph-view-swatches" role="radiogroup" aria-label={labels.groupQuery}>
                                    {GRAPH_VIEW_COLOURS.map((colour) => (
                                        <label key={colour} className="starci-graph-view-swatch" data-colour={colour} title={labels.colours[colour]}>
                                            <input type="radio" name={`${base}-group-${String(index)}`} checked={group.colour === colour} aria-label={labels.colours[colour]} onChange={() => setGroup(index, { colour })} />
                                        </label>
                                    ))}
                                    <IconButton glyph="close" label={labels.removeGroup} onPress={() => set("groups", settings.groups.filter((_, at) => at !== index))} />
                                </div>
                            </div>
                        ))}
                        <Button
                            variant="border"
                            onPress={() => set("groups", [...settings.groups, { query: "", colour: GRAPH_VIEW_COLOURS[settings.groups.length % GRAPH_VIEW_COLOURS.length] ?? "accent" }])}
                        >
                            {labels.addGroup}
                        </Button>
                    </div>
                }
            />
            <Disclosure
                title={labels.display}
                kind="quiet"
                body={
                    <div className="starci-graph-view-section">
                        <SwitchRow label={labels.showLabels} isSelected={settings.showLabels} onChange={(value) => set("showLabels", value)} />
                        <SwitchRow label={labels.showArrows} isSelected={settings.showArrows} onChange={(value) => set("showArrows", value)} />
                        <SliderRow label={labels.nodeSize} value={settings.nodeSize} min={0.5} max={2} step={0.1} onChange={(value) => set("nodeSize", value)} />
                        {labels.labelZoom === undefined ? null : <SliderRow label={labels.labelZoom} value={settings.labelZoom ?? 0} min={0} max={2} step={0.05} onChange={(value) => set("labelZoom", value)} />}
                    </div>
                }
            />
            <Disclosure
                title={labels.forces}
                kind="quiet"
                body={
                    <div className="starci-graph-view-section">
                        <SliderRow label={labels.repel} value={settings.repel} min={0.2} max={3} step={0.1} onChange={(value) => set("repel", value)} />
                        <SliderRow label={labels.linkDistance} value={settings.linkDistance} min={0.2} max={3} step={0.1} onChange={(value) => set("linkDistance", value)} />
                        {hasClusters ? <SliderRow label={labels.centre} value={settings.centre} min={0.2} max={3} step={0.1} onChange={(value) => set("centre", value)} /> : null}
                    </div>
                }
            />
        </div>
    )
}

/**
 * Use when an app still draws its vault with it; not in new work: `KnowledgeGraph`.
 *
 * EXT (graph) - `GraphView` (0.64.43): the graph of a vault's notes, drawn at the places the server gave (its layout keeps nodes and labels
 * apart); the view never moves a node itself. A note is a circle (neutral, the open note in the accent colour), a record a rounded square in
 * the success colour, a file a small neutral square, a failed node in the danger colour; its label under it (12 on a 16 line, its top 4
 * under the node). Links are solid lines that stop at the nodes' edges, with an arrowhead when `showArrows`.
 *
 * The wheel or a pinch zooms, a drag on the ground pans, the view fits the graph on load and by its fit button. Pointing at a node dims every
 * node and link that is not it or a neighbour. Dragging a node moves it and pins it where it is dropped (a double click puts it back); a
 * press opens it (`onOpen`). The settings panel (top end, folding) filters, colours by group, shows labels and arrows and scales the nodes (their
 * press area and their labels follow); it reports the forces through `onSettingsChange`, which the app answers with a new layout. `compact` is the small local graph of a side panel.
 */
export const GraphView = ({ nodes, edges, bounds, labels, settings: given, onSettingsChange, onOpen, compact = false }: GraphViewProps): ReactElement => {
    const [own, setOwn] = useState<GraphViewSettings>(GRAPH_VIEW_DEFAULT_SETTINGS)
    const settings = given ?? own
    const changeSettings = (next: GraphViewSettings): void => {
        if (given === undefined) setOwn(next)
        onSettingsChange?.(next)
    }
    const canvas = useRef<HTMLDivElement>(null)
    const [size, setSize] = useState<{ readonly width: number; readonly height: number } | undefined>(undefined)
    const [view, setView] = useState<View | undefined>(undefined)
    const [hover, setHover] = useState<string | null>(null)
    const [pins, setPins] = useState<ReadonlyMap<string, Point>>(new Map())
    const [isPanelOpen, setPanelOpen] = useState(false)
    const gesture = useRef<Gesture>({ down: new Map(), pinch: null, moved: false, node: null, offset: { x: 0, y: 0 } })
    const fitted = useRef<GraphViewBounds | null>(null)
    const openLater = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    const markerId = `${useId().replace(/:/gu, "")}-arrow`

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
        return () => observer.disconnect()
    }, [])
    // Fit on load and whenever the server sends a new layout (new bounds); a resize of the canvas afterwards keeps the person's view.
    useLayoutEffect(() => {
        if (size === undefined || size.width === 0 || fitted.current === bounds) return
        fitted.current = bounds
        setView(fitView(bounds, size))
    }, [bounds, size])
    // Pins of nodes that left the graph are dropped.
    useEffect(() => {
        setPins((now) => {
            const ids = new Set(nodes.map((node) => node.id))
            const kept = [...now].filter(([id]) => ids.has(id))
            return kept.length === now.size ? now : new Map(kept)
        })
    }, [nodes])
    const fit = useCallback((): void => {
        if (size !== undefined) setView(fitView(bounds, size))
    }, [bounds, size])
    const zoomBy = (factor: number): void => {
        if (size !== undefined) setView((now) => (now === undefined ? now : zoomAbout(now, factor, { x: size.width / 2, y: size.height / 2 })))
    }
    // The wheel zooms about the pointer; a passive listener could not keep the page from scrolling.
    useEffect(() => {
        const element = canvas.current
        if (element === null) return undefined
        const onWheel = (event: WheelEvent): void => {
            event.preventDefault()
            const box = element.getBoundingClientRect()
            const factor = Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0015))
            setView((now) => (now === undefined ? now : zoomAbout(now, factor, { x: event.clientX - box.left, y: event.clientY - box.top })))
        }
        element.addEventListener("wheel", onWheel, { passive: false })
        return () => element.removeEventListener("wheel", onWheel)
    }, [])

    const shown = useMemo(() => visibleGraph(nodes, edges, settings), [nodes, edges, settings])
    // The compact view has no panel: it draws the nodes at their own size.
    const scale = compact ? 1 : settings.nodeSize
    const placed = useMemo(() => shown.nodes.map((node) => ({ ...node, radius: node.radius * scale, ...(pins.get(node.id) ?? {}) })), [shown.nodes, pins, scale])
    const byId = useMemo(() => new Map(placed.map((node) => [node.id, node] as const)), [placed])
    const neighbours = useMemo(() => {
        if (hover === null) return null
        const set = new Set<string>([hover])
        for (const edge of shown.edges) {
            if (edge.source === hover) set.add(edge.target)
            if (edge.target === hover) set.add(edge.source)
        }
        return set
    }, [hover, shown.edges])
    const labelsShown = settings.showLabels && (settings.labelZoom === undefined || view === undefined || view.k >= settings.labelZoom)

    const toGraph = (clientX: number, clientY: number): Point => {
        const box = canvas.current?.getBoundingClientRect()
        const now = view ?? { x: 0, y: 0, k: 1 }
        return { x: (clientX - (box?.left ?? 0) - now.x) / now.k, y: (clientY - (box?.top ?? 0) - now.y) / now.k }
    }
    const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
        if (event.pointerType === "mouse" && event.button !== 0) return
        if ((event.target as Element).closest(".starci-graph-view-controls, .starci-graph-view-settings") !== null) return
        const g = gesture.current
        g.down.set(event.pointerId, { x: event.clientX, y: event.clientY })
        if (g.down.size === 1) {
            g.moved = false
            const id = (event.target as Element).closest<SVGElement>("[data-node-id]")?.dataset["nodeId"] ?? null
            g.node = id
            const node = id === null ? undefined : byId.get(id)
            const at = toGraph(event.clientX, event.clientY)
            g.offset = node === undefined ? { x: 0, y: 0 } : { x: node.x - at.x, y: node.y - at.y }
        }
        if (g.down.size === 2) {
            const [a, b] = [...g.down.values()]
            g.pinch = a === undefined || b === undefined ? null : Math.hypot(a.x - b.x, a.y - b.y)
            g.node = null
            g.moved = true
        }
    }
    const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
        const g = gesture.current
        const last = g.down.get(event.pointerId)
        if (last === undefined || view === undefined) return
        const now = { x: event.clientX, y: event.clientY }
        if (g.down.size === 2) {
            const [c, d] = [...g.down.values()]
            g.down.set(event.pointerId, now)
            const [a, b] = [...g.down.values()]
            if (a === undefined || b === undefined || c === undefined || d === undefined || g.pinch === null) return
            const distance = Math.hypot(a.x - b.x, a.y - b.y)
            const box = event.currentTarget.getBoundingClientRect()
            const zoomed = zoomAbout(view, distance / g.pinch, { x: (a.x + b.x) / 2 - box.left, y: (a.y + b.y) / 2 - box.top })
            g.pinch = distance
            setView({ ...zoomed, x: zoomed.x + ((a.x + b.x) - (c.x + d.x)) / 2, y: zoomed.y + ((a.y + b.y) - (c.y + d.y)) / 2 })
            return
        }
        const dx = now.x - last.x
        const dy = now.y - last.y
        if (!g.moved && Math.hypot(dx, dy) < DRAG_SLOP) return
        if (!g.moved) event.currentTarget.setPointerCapture(event.pointerId)
        g.moved = true
        g.down.set(event.pointerId, now)
        if (g.node !== null) {
            const id = g.node
            const at = toGraph(now.x, now.y)
            setPins((pinned) => new Map(pinned).set(id, { x: at.x + g.offset.x, y: at.y + g.offset.y }))
            return
        }
        setView({ ...view, x: view.x + dx, y: view.y + dy })
    }
    const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
        const g = gesture.current
        if (!g.down.has(event.pointerId)) return
        g.down.delete(event.pointerId)
        if (g.down.size < 2) g.pinch = null
        if (g.down.size === 0) {
            const id = g.node
            const pressed = !g.moved && id !== null ? byId.get(id) : undefined
            g.node = null
            if (pressed === undefined) return
            const given = nodes.find((node) => node.id === pressed.id) ?? pressed
            // A pinned node waits for a second press: a double click puts it back and opens nothing.
            if (!pins.has(pressed.id)) onOpen?.(given)
            else openLater.current = setTimeout(() => onOpen?.(given), DOUBLE_PRESS_MS)
        }
    }
    const onNodeKey = (event: KeyboardEvent<SVGGElement>, node: GraphViewNode): void => {
        if (event.key !== "Enter" && event.key !== " ") return
        event.preventDefault()
        onOpen?.(nodes.find((each) => each.id === node.id) ?? node)
    }

    const transform = view === undefined ? undefined : `translate(${String(view.x)} ${String(view.y)}) scale(${String(view.k)})`
    const arrowGap = settings.showArrows ? ARROW_GAP : 0
    return (
        <div className="starci-graph-view" data-compact={compact ? "true" : "false"} data-component="GraphView">
            <div
                ref={canvas}
                className="starci-graph-view-canvas"
                role="group"
                aria-label={labels.graph}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                onPointerLeave={() => setHover(null)}
            >
                <svg className="starci-graph-view-svg" aria-hidden={placed.length === 0 ? true : undefined}>
                    <defs>
                        <marker id={markerId} viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse" markerUnits="strokeWidth">
                            <path className="starci-graph-view-arrow" d="M0 0L10 5L0 10z" />
                        </marker>
                    </defs>
                    {transform === undefined ? null : (
                        <g transform={transform}>
                            <g className="starci-graph-view-edges">
                                {shown.edges.map((edge) => {
                                    const source = byId.get(edge.source)
                                    const target = byId.get(edge.target)
                                    if (source === undefined || target === undefined) return null
                                    const line = edgeLine(source, target, arrowGap)
                                    if (line === null) return null
                                    const lit = neighbours !== null && (edge.source === hover || edge.target === hover)
                                    return (
                                        <line
                                            key={`${edge.source}>${edge.target}`}
                                            className="starci-graph-view-edge"
                                            data-dim={neighbours !== null && !lit ? "true" : "false"}
                                            data-lit={lit ? "true" : "false"}
                                            {...line}
                                            {...(settings.showArrows ? { markerEnd: `url(#${markerId})` } : {})}
                                        />
                                    )
                                })}
                            </g>
                            <g className="starci-graph-view-nodes">
                                {placed.map((node) => {
                                    const colour = node.isCurrent === true ? undefined : groupColourOf(node, settings.groups)
                                    const dim = neighbours !== null && !neighbours.has(node.id)
                                    const side = node.radius * 2
                                    return (
                                        <g
                                            key={node.id}
                                            className="starci-graph-view-node"
                                            data-node-id={node.id}
                                            data-kind={node.kind}
                                            data-current={node.isCurrent === true ? "true" : "false"}
                                            data-pinned={pins.has(node.id) ? "true" : "false"}
                                            data-dim={dim ? "true" : "false"}
                                            {...(node.tone === undefined ? {} : { "data-tone": node.tone })}
                                            {...(colour === undefined ? {} : { "data-colour": colour })}
                                            role="button"
                                            tabIndex={0}
                                            aria-label={node.label}
                                            onPointerEnter={() => setHover(node.id)}
                                            onPointerLeave={() => setHover((now) => (now === node.id ? null : now))}
                                            onFocus={() => setHover(node.id)}
                                            onBlur={() => setHover(null)}
                                            onKeyDown={(event) => onNodeKey(event, node)}
                                            onDoubleClick={() => {
                                                if (openLater.current !== undefined) clearTimeout(openLater.current)
                                                setPins((pinned) => {
                                                    if (!pinned.has(node.id)) return pinned
                                                    const next = new Map(pinned)
                                                    next.delete(node.id)
                                                    return next
                                                })
                                            }}
                                        >
                                            {node.kind === "note" ? (
                                                <circle className="starci-graph-view-mark" cx={node.x} cy={node.y} r={node.radius} />
                                            ) : (
                                                <rect
                                                    className="starci-graph-view-mark"
                                                    x={node.x - node.radius}
                                                    y={node.y - node.radius}
                                                    width={side}
                                                    height={side}
                                                    rx={node.kind === "record" ? node.radius * 0.35 : node.radius * 0.15}
                                                />
                                            )}
                                            {labelsShown ? (
                                                <text className="starci-graph-view-label" x={node.x} y={node.y + node.radius + GRAPH_VIEW_LABEL.gap + GRAPH_VIEW_LABEL.line / 2} textAnchor="middle" dominantBaseline="central">
                                                    {node.label}
                                                </text>
                                            ) : null}
                                        </g>
                                    )
                                })}
                            </g>
                        </g>
                    )}
                </svg>
            </div>
            <div className="starci-graph-view-controls" role="group" aria-label={labels.fit}>
                {compact ? null : <IconButton source={HeroPlus} label={labels.zoomIn} onPress={() => zoomBy(1.25)} />}
                {compact ? null : <IconButton source={HeroMinus} label={labels.zoomOut} onPress={() => zoomBy(0.8)} />}
                <IconButton source={HeroArrowsPointingOut} label={labels.fit} onPress={fit} />
            </div>
            {compact ? null : (
                <div className="starci-graph-view-settings" data-open={isPanelOpen ? "true" : "false"}>
                    <IconButton source={HeroAdjustmentsHorizontal} label={labels.settings} isActive={isPanelOpen} aria-expanded={isPanelOpen} onPress={() => setPanelOpen((open) => !open)} />
                    {isPanelOpen ? (
                        <div className="starci-graph-view-panel" role="region" aria-label={labels.settings}>
                            <SettingsPanel settings={settings} onChange={changeSettings} labels={labels} hasClusters={hasSeveralClusters(shown.nodes, shown.edges)} />
                        </div>
                    ) : null}
                </div>
            )}
        </div>
    )
}
