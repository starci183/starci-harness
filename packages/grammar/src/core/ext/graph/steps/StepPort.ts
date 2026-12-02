"use client"

import { Handle, Position, type Connection } from "@xyflow/react"
import { createElement as h, type ReactElement } from "react"
import type { LayoutPort, PortSide } from "../layout.js"

/** The xyflow side of a layout port's side. */
const SIDE: Readonly<Record<PortSide, Position>> = { NORTH: Position.Top, SOUTH: Position.Bottom, EAST: Position.Right, WEST: Position.Left }

/** The port ids of the two ends of a connection a person drew, the handles' ids (`in`, `out`, `side`, `out:1`, ...). */
export interface StepPortEnds {
    readonly sourcePort: string | undefined
    readonly targetPort: string | undefined
}

export interface StepPortProps {
    /** The port the handle stands for (its `id` and `side`), as a step part gives it to `renderPort`. */
    readonly port: LayoutPort
    /** The edit view: the handle shows as a small ring dot and a person may drag a new wire from it or onto it. Left out, hidden and not connectable. */
    readonly editable?: boolean
    /**
     * Fires when a person draws a wire from or onto this handle (xyflow's `Handle` `onConnect`), with the source and target node ids and the two ports:
     * the app adds the road (NIVO's "Sửa luồng").
     */
    readonly onConnect?: (source: string, target: string, ports: StepPortEnds) => void
}

/** Whether a port is an entry: its id starts with `in` (`in`, `in:0`, ...), so its handle is a target; every other port is a source. */
export const isEntryPort = (id: string): boolean => id.startsWith("in")

/**
 * The app's handle at a step part's port in the Grammar look (owner 2026-12-02, decision 5), so an edit graph uses the same top-down shapes graph as the
 * view: an xyflow `Handle` with the port's id, a `target` for an entry (`isEntryPort`) and a `source` otherwise, on the side of the `LayoutPort`. Read-only
 * (no `editable`) it is hidden and not connectable, there only so the wires end on it; `editable`, it is a small ring dot on the surface (the accent ring
 * on hover) and `isConnectable`. Give it through the parts' `renderPort`: `renderPort={(port) => h(StepPort, { port, editable, onConnect })}`; the part
 * stands it at the port's point.
 */
export const StepPort = ({ port, editable, onConnect }: StepPortProps): ReactElement =>
    h(Handle, {
        id: port.id,
        type: isEntryPort(port.id) ? "target" : "source",
        position: SIDE[port.side],
        isConnectable: editable === true,
        // The edit look is a class: xyflow's Handle takes no data attributes in its props' type.
        className: editable === true ? "starci-step-port starci-step-port--editable nodrag nopan" : "starci-step-port nodrag nopan",
        ...(onConnect === undefined ? {} : { onConnect: (connection: Connection) => onConnect(connection.source, connection.target, { sourcePort: connection.sourceHandle ?? undefined, targetPort: connection.targetHandle ?? undefined }) }),
    })
