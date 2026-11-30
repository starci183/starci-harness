"use client"

import { createElement as h, type ReactElement } from "react"
import { STEP_CARD_DASH, STEP_CARD_EDGE, type StepCardRowTone } from "../StepCard.js"
import { roundedPath } from "./StepEdge.js"

/**
 * THE WIRE of a workflow step graph (owner, "Bổ sung 3: đường nối" and the approved canvas, 2026-11-27). One look for every app, drawn once here:
 *
 * - **Ends.** A wire leaves and enters a card only at the middle of one of its four sides (a control step's row: the middle of that row on the right edge).
 *   It starts with a hollow dot (`WIRE.dot` radius, on the surface, ringed in the wire's colour) whose centre is ON the source's border, and ends with an
 *   open V (`WIRE.arrow` long, stroke only, the wire's colour and width) whose point touches the target's border: never inside it, never short of it.
 * - **No words.** A wire carries no label: a branch's meaning is its control step's row and the wire's colour.
 * - **One colour** (owner 2026-12-01, "chốt 1 màu thôi"). Every wire is the graph's line colour, whatever its row's `tone`; the tone only says solid (the
 *   main road) or dashed (every other road, `STEP_CARD_EDGE`). A colour on a wire is the run's state alone: a taken wire is success green, an untaken one
 *   fades (`run`). The stroke is never set inline, so the run's colour always wins.
 */
export const WIRE = { dot: 4, arrow: 10, corner: 10, width: 1.5 } as const

type Point = { readonly x: number; readonly y: number }

export interface StepWireProps {
    /** The route from the source's border to the target's border, in the canvas frame (orthogonal: each run across or down). */
    readonly points: readonly Point[]
    /** The row's tone of a wire out of a control step's row: `main` solid, any other dashed. Left out, a plain solid wire. */
    readonly tone?: StepCardRowTone
    /** A wire the run went along (green), or one it did not reach (faded). Left out, the plain line. */
    readonly run?: "taken" | "untaken"
    /** An extra class on the wire's group (the app's own hooks). */
    readonly className?: string
}

/**
 * One wire, as SVG inside an xyflow edge (or any SVG): the rounded orthogonal line, the hollow start dot centred on the source's border and the open V
 * whose point touches the target's border. The line stops where the V's stroke starts, so the two never overlap into a blob.
 */
export const StepWire = ({ points, tone, run, className }: StepWireProps): ReactElement | null => {
    const first = points[0]
    const end = points[points.length - 1]
    const before = [...points].reverse().find((point) => end !== undefined && (point.x !== end.x || point.y !== end.y))
    if (first === undefined || end === undefined || before === undefined) return null
    const dir = { x: Math.sign(end.x - before.x), y: Math.sign(end.y - before.y) }
    // The V's point sits half its stroke short of the border, so the drawn point (a round join) touches it; the line ends there too.
    const inset = WIRE.width / 2
    const tip = { x: end.x - dir.x * inset, y: end.y - dir.y * inset }
    const line = [...points.slice(0, -1), tip].map((point) => [point.x, point.y] as const)
    // The tone sets the dashes only; the stroke stays the stylesheet's (`--starci-graph-wire-stroke`), which is the line colour or the run's.
    const style = tone !== undefined && STEP_CARD_EDGE[tone].dashed ? { strokeDasharray: STEP_CARD_DASH } : undefined
    const angle = (Math.atan2(dir.y, dir.x) * 180) / Math.PI
    return h(
        "g",
        { className: className === undefined ? "starci-graph-wire" : `starci-graph-wire ${className}`, "data-tone": tone, "data-run": run },
        h("path", { className: "starci-graph-wire-line", d: roundedPath(line, WIRE.corner), ...(style === undefined ? {} : { style }) }),
        h("circle", { className: "starci-graph-wire-dot", cx: first.x, cy: first.y, r: WIRE.dot }),
        h(
            "g",
            { transform: `translate(${String(tip.x)} ${String(tip.y)}) rotate(${String(angle)})` },
            h("path", { className: "starci-graph-wire-arrow", d: `M${String(-WIRE.arrow)} ${String(-WIRE.arrow / 2)}L0 0L${String(-WIRE.arrow)} ${String(WIRE.arrow / 2)}` }),
        ),
    )
}

/** One entry of the wire legend: a row tone (whose look it draws: `main` solid, any other dashed) and the app's words ("nhánh chính", "nhánh khác"). */
export interface WireLegendItem {
    readonly tone: StepCardRowTone
    readonly label: string
}

export interface WireLegendProps {
    readonly items: readonly WireLegendItem[]
    /** The legend's name for assistive technology ("Màu đường nối"). */
    readonly label: string
}

/**
 * The small legend of the wires, at the bottom right inside the graph's frame (the approved canvas): a 16px stroke in the one line colour, solid or
 * dashed by the item's tone (`STEP_CARD_EDGE`), and its words. With one colour there are two looks, so a graph lists two items: the main road
 * (`tone: "main"`, "nhánh chính") and the others (any other tone, "nhánh khác"). A graph shows it only when it has a control step.
 */
export const WireLegend = ({ items, label }: WireLegendProps): ReactElement | null =>
    items.length === 0
        ? null
        : h(
              "ul",
              { className: "starci-graph-wire-legend starci-type-caption", "aria-label": label },
              items.map((item) =>
                  h(
                      "li",
                      { key: `${item.tone}:${item.label}`, className: "starci-graph-wire-legend-item", "data-tone": item.tone },
                      h("span", { className: "starci-graph-wire-legend-swatch", "data-dashed": STEP_CARD_EDGE[item.tone].dashed ? "true" : undefined, "aria-hidden": true }),
                      item.label,
                  ),
              ),
          )
