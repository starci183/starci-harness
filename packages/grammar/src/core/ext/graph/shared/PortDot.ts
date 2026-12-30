"use client"

import { ViewportPortal } from "@xyflow/react"
import { createElement as h, useLayoutEffect, useRef, useState, type ReactElement, type SVGProps } from "react"

export interface PortDotProps {
    /** The classes and data facts of the line that leaves here, which the stylesheet tones the ring by. */
    readonly line: SVGProps<SVGGElement> & { readonly [fact: `data-${string}`]: string | undefined }
    /** The circle itself. */
    readonly dot: SVGProps<SVGCircleElement>
}

/**
 * The dot where a line leaves its port, drawn once and whole IN FRONT of the step: an xyflow canvas paints its edges under its nodes, so a dot in the
 * edge's own SVG loses the half the step covers. Inside a canvas it moves to the viewport's front layer, keeping the edge's classes so its ring is the
 * line's colour; in a plain SVG (no canvas) it stays where it is written.
 */
export const PortDot = ({ line, dot }: PortDotProps): ReactElement => {
    const anchor = useRef<SVGGElement>(null)
    const [edge, setEdge] = useState<string | null>(null)
    // No dependency list: the edge's classes follow the run, and an unchanged string renders nothing again.
    useLayoutEffect(() => {
        const here = anchor.current
        if (here === null || here.closest(".react-flow") === null) return
        setEdge(here.closest(".react-flow__edge")?.getAttribute("class") ?? "react-flow__edge")
    })
    return h(
        "g",
        { ref: anchor },
        edge === null
            ? h("circle", dot)
            : h(ViewportPortal, null, h("svg", { className: "starci-graph-port-dot", "aria-hidden": true }, h("g", { className: edge.replace("react-flow__edge", "") }, h("g", line, h("circle", dot))))),
    )
}
