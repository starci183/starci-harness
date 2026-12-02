"use client"

import { ReactFlow, ReactFlowProvider, type Edge, type EdgeProps, type Node, type NodeProps } from "@xyflow/react"
import { createElement as h, Fragment, useMemo, type ReactElement, type ReactNode } from "react"

/** One node of a step canvas: its id, its top-left corner from the layout (`FlowLayout.positions`), its box, and the part it draws (rendered inside the node). */
export interface StepCanvasNode {
    readonly id: string
    readonly position: { readonly x: number; readonly y: number }
    readonly width?: number
    readonly height?: number
    /** The step part (`StepCard` in its frame, `StepShape`, `StepBar`, `LoopNode`, `StepJump`), drawn inside the node, so a `StepPort` in it knows its node. */
    readonly draw: () => ReactNode
}

/** One road of a step canvas: its ends (node ids and port ids, the handles' ids) and its wire (`StepWire` on the layout's route, in the canvas frame). */
export interface StepCanvasWire {
    readonly id: string
    readonly source: string
    readonly target: string
    readonly sourcePort?: string
    readonly targetPort?: string
    readonly draw: () => ReactNode
}

export interface StepCanvasProps {
    readonly nodes: readonly StepCanvasNode[]
    readonly wires: readonly StepCanvasWire[]
    /** The edit view: a person may draw a road between two `StepPort` dots. Left out, read-only. Nothing is ever dragged (auto-layout only). */
    readonly editable?: boolean
}

type PartData = { readonly draw: () => ReactNode }

const PartNode = ({ data }: NodeProps<Node<PartData>>): ReactElement => h(Fragment, null, data.draw())
const WireEdge = ({ data }: EdgeProps<Edge<PartData>>): ReactElement | null => (data === undefined ? null : h(Fragment, null, data.draw()))
const NODE_TYPES = { part: PartNode }
const EDGE_TYPES = { wire: WireEdge }

/**
 * The smallest xyflow host for a top-down step graph drawn with the step parts (owner 2026-12-02): every node a part at the place the layout gave it,
 * every road the app's `StepWire` on its route, fitted on load, never dragged and nothing selected. An app with a canvas of its own (NIVO's) draws the
 * same parts the same way; this one serves a page with no canvas of its own and the stories. The parent gives it a height.
 */
export const StepCanvas = ({ nodes, wires, editable }: StepCanvasProps): ReactElement => {
    const rfNodes = useMemo(
        () =>
            nodes.map(
                (node): Node<PartData> => ({
                    id: node.id,
                    type: "part",
                    position: { x: node.position.x, y: node.position.y },
                    data: { draw: node.draw },
                    ...(node.width === undefined ? {} : { width: node.width }),
                    ...(node.height === undefined ? {} : { height: node.height }),
                    draggable: false,
                    selectable: false,
                }),
            ),
        [nodes],
    )
    const rfEdges = useMemo(
        () =>
            wires.map(
                (wire): Edge<PartData> => ({
                    id: wire.id,
                    source: wire.source,
                    target: wire.target,
                    sourceHandle: wire.sourcePort ?? null,
                    targetHandle: wire.targetPort ?? null,
                    type: "wire",
                    data: { draw: wire.draw },
                    selectable: false,
                    focusable: false,
                }),
            ),
        [wires],
    )
    return h(
        ReactFlowProvider,
        null,
        h(ReactFlow, {
            className: "starci-step-canvas",
            nodes: rfNodes,
            edges: rfEdges,
            nodeTypes: NODE_TYPES,
            edgeTypes: EDGE_TYPES,
            nodesDraggable: false,
            nodesConnectable: editable === true,
            elementsSelectable: false,
            fitView: true,
            proOptions: { hideAttribution: true },
        }),
    )
}
