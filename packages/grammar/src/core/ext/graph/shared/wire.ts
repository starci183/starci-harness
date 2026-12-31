"use client"

import { createElement as h, type KeyboardEvent, type MouseEvent, type ReactElement } from "react"
import { type StepCardRowTone } from "../StepCard.js"
import { STEP_CARD_DASH } from "../stepCardLook.js"
import { HeroPlus } from "../../../leaf/Icon/heroicons.js"
import { measureLabel } from "./canvas.js"
import { roundedPath } from "./StepEdge.js"
import { stepStateTone } from "../steps/stateRules.js"
import type { InlineStatusState } from "../../../leaf/InlineStatus/index.js"
import { WIRE } from "./wireSize.js"
import { PortDot } from "./PortDot.js"

type Point = { readonly x: number; readonly y: number }

export interface StepWireProps {
    /** The route from the source's border to the target's border, in the canvas frame (orthogonal: each run across or down). */
    readonly points: readonly Point[]
    /** The row's tone of a wire out of a control step's row, kept on the wire as `data-tone` for the app's hooks; it never changes the look. */
    readonly tone?: StepCardRowTone
    /** A wire the run went along (solid, success green), or one it did not take (dashed, faded). Left out, the plain solid line. */
    readonly run?: "taken" | "untaken"
    /**
     * The state of the step this wire leads to, in a run: a taken wire takes that step's
     * tone (`stepStateTone`), so the road into a running step is the info blue of its outline, into a step waiting on approval the warning tone, into a
     * failed one danger, into a done one success green. Left out, a taken wire is success green.
     */
    readonly toward?: InlineStatusState
    /** `timeout`: a wait ran out, or an until loop hit its limit (`exhausted`), kept as `data-road`; the look is the plain line, its words say it. */
    readonly road?: "timeout"
    /** The case's or branch's words, the app's ("Regular guest", "overdue"), in a pill centred on the line; on a taken wire bold after a check. */
    readonly label?: string
    /**
     * The middle of the words' box where the layout put it (an inline ELK label, `Route.label`): the pill is centred there, in the room ELK reserved for it.
     * Left out, the pill stands on the middle of the first segment long enough to hold it.
     */
    readonly labelAt?: Point
    /** The wire's id (the app's edge id), given back by `onInsert`. */
    readonly id?: string
    /** The edit view: the dot of the port it leaves and the "+" insert button at the middle of the line. Left out, read-only: the line alone. */
    readonly editable?: boolean
    /** Fires with the wire's `id` when its "+" is pressed (click, Enter or Space): the app inserts a step on this wire. */
    readonly onInsert?: (edgeId: string) => void
    /** The insert button's words for assistive technology, the app's ("Add a step here"). */
    readonly insertLabel?: string
}

/** One straight run of a route: its ends, its length and its middle. */
interface Segment {
    readonly from: Point
    readonly to: Point
    readonly length: number
    readonly across: boolean
}

const segmentsOf = (points: readonly Point[]): readonly Segment[] =>
    points.slice(1).flatMap((to, index) => {
        const from = points[index]
        if (from === undefined) return []
        const length = Math.hypot(to.x - from.x, to.y - from.y)
        return length === 0 ? [] : [{ from, to, length, across: Math.abs(to.x - from.x) >= Math.abs(to.y - from.y) }]
    })

/** The point `t` (0 to 1) along a segment. */
const along = (segment: Segment, t: number): Point => ({ x: segment.from.x + (segment.to.x - segment.from.x) * t, y: segment.from.y + (segment.to.y - segment.from.y) * t })

/** The longest of some segments (the first of equals), or undefined when there are none. */
const longest = (segments: readonly Segment[]): Segment | undefined => segments.reduce<Segment | undefined>((best, segment) => (best === undefined || segment.length > best.length ? segment : best), undefined)

/** The size of a wire's pill: the words measured in the page's font (`measureLabel`, which adds 20 of padding) less that padding, plus the pill's own. */
const pillSize = (words: string, taken: boolean): { readonly width: number; readonly height: number; readonly text: number } => {
    const text = Math.max(0, measureLabel(words).width - 20)
    // A taken pill's words are bold: about a tenth wider than the measure's regular weight.
    const drawn = taken ? Math.ceil(text * 1.1) : text
    const { height, pad, check, gap } = WIRE.pill
    return { width: drawn + 2 * pad + (taken ? check + gap : 0), height, text: drawn }
}

/** The parts of a segment (0 to 1 along it) that a box centred on `at` leaves free, a little clear of it. */
const freeOf = (segment: Segment, at: Point | undefined, box: { readonly width: number; readonly height: number } | undefined): readonly (readonly [number, number])[] => {
    if (at === undefined || box === undefined) return [[0, 1]]
    const { from, to, length, across } = segment
    const isOff = across ? Math.abs(at.y - from.y) > box.height / 2 : Math.abs(at.x - from.x) > box.width / 2
    if (isOff) return [[0, 1]]
    const middle = across ? (at.x - from.x) / (to.x - from.x) : (at.y - from.y) / (to.y - from.y)
    const half = ((across ? box.width : box.height) / 2 + 2) / length
    return [[0, Math.min(1, middle - half)], [Math.max(0, middle + half), 1]]
}

/**
 * Where a wire's words and insert button stand: the words where the layout put them, else on the middle of the first segment long enough to hold them (their
 * extent along it and `WIRE.room` each side), else of the longest; the button in the middle of the longest run the words leave free.
 */
const placesOf = (points: readonly Point[], pill: { readonly width: number; readonly height: number } | undefined, labelAt: Point | undefined): { readonly pill?: Point; readonly insert?: Point } => {
    const segments = segmentsOf(points)
    const extent = (segment: Segment, box: { readonly width: number; readonly height: number }): number => (segment.across ? box.width : box.height)
    const host = pill === undefined ? undefined : (segments.find((segment) => segment.length >= extent(segment, pill) + 2 * WIRE.room) ?? longest(segments))
    const pillAt = pill === undefined ? undefined : (labelAt ?? (host === undefined ? undefined : along(host, 0.5)))
    const runs = segments.flatMap((segment) => freeOf(segment, pillAt, pill).filter(([a, b]) => b > a).map(([a, b]) => ({ at: along(segment, (a + b) / 2), length: (b - a) * segment.length })))
    const free = runs.reduce<(typeof runs)[number] | undefined>((best, run) => (best === undefined || run.length > best.length ? run : best), undefined)
    return { ...(pillAt === undefined ? {} : { pill: pillAt }), ...(free === undefined ? {} : { insert: free.at }) }
}

/**
 * One road of a step graph, as SVG inside an xyflow edge (or any SVG): the solid orthogonal line with rounded corners from the source's border to the target's,
 * its words on the line. It carries no mark at its ends; the edit view adds the dot of its port and its "+" insert button.
 */
export const StepWire = ({ points, tone, run, toward, road, label, labelAt, id, editable, onInsert, insertLabel }: StepWireProps): ReactElement | null => {
    const first = points[0]
    if (first === undefined || points.every((point) => point.x === first.x && point.y === first.y)) return null
    const line = points.map((point) => [point.x, point.y] as const)
    // Every wire is solid; only a road the run did not take is dashed. The stroke stays the stylesheet's: the line colour or the run's.
    const style = run === "untaken" ? { strokeDasharray: STEP_CARD_DASH } : undefined
    const words = label === undefined || label === "" ? null : label
    // A taken case's words follow the Heroicons check (a 12px path, never a typed character) inside the pill.
    const taken = words !== null && run === "taken"
    const size = words === null ? undefined : pillSize(words, taken)
    const canInsert = editable === true && id !== undefined
    const places = placesOf(points, size, labelAt)
    const insert = (): void => {
        if (id !== undefined) onInsert?.(id)
    }
    return h(
        "g",
        { className: "starci-graph-wire", "data-tone": tone, "data-run": run, "data-toward": run === "taken" && toward !== undefined ? stepStateTone(toward) : undefined, "data-road": road, "data-wire": id },
        h("path", { className: "starci-graph-wire-line", d: roundedPath(line, WIRE.corner, WIRE.trunk), ...(style === undefined ? {} : { style }) }),
        editable === true
            ? h(PortDot, {
                  line: { className: "starci-graph-wire", "data-tone": tone, "data-run": run, "data-toward": run === "taken" && toward !== undefined ? stepStateTone(toward) : undefined },
                  dot: { className: "starci-graph-wire-dot", cx: first.x, cy: first.y, r: WIRE.dot },
              })
            : null,
        words === null || size === undefined || places.pill === undefined ? null : wirePill(words, taken, size, places.pill),
        !canInsert || places.insert === undefined
            ? null
            : h(
                  "g",
                  {
                      className: "starci-graph-wire-insert nodrag nopan",
                      role: "button",
                      tabIndex: 0,
                      "aria-label": insertLabel,
                      transform: `translate(${String(places.insert.x)} ${String(places.insert.y)})`,
                      onClick: (event: MouseEvent) => {
                          event.stopPropagation()
                          insert()
                      },
                      onKeyDown: (event: KeyboardEvent) => {
                          if (event.key !== "Enter" && event.key !== " ") return
                          event.preventDefault()
                          event.stopPropagation()
                          insert()
                      },
                  },
                  h("circle", { className: "starci-graph-wire-insert-ring", r: WIRE.insert / 2 }),
                  // The plus, its 24 frame scaled to 12px and centred on the button.
                  h("path", { className: "starci-graph-wire-insert-plus", d: HeroPlus.paths.join(""), transform: "translate(-6 -6) scale(0.5)" }),
              ),
    )
}

/** A wire's words centred on `at`: the surface behind them, so the line breaks there, and the check before them on a taken wire. */
const wirePill = (words: string, taken: boolean, size: { readonly width: number; readonly height: number; readonly text: number }, at: Point): ReactElement => {
    const { pad, check, gap } = WIRE.pill
    const left = at.x - size.width / 2
    const textX = left + pad + (taken ? check + gap : 0)
    return h(
        "g",
        { className: "starci-graph-wire-words" },
        h("rect", { className: "starci-graph-wire-pill", x: left, y: at.y - size.height / 2, width: size.width, height: size.height }),
        taken ? h("path", { className: "starci-graph-wire-check", d: "m4.5 12.75 6 6 9-13.5", transform: `translate(${String(left + pad)} ${String(at.y - check / 2)}) scale(0.5)` }) : null,
        h("text", { className: "starci-graph-wire-label", x: textX, y: at.y }, words),
    )
}

/** One entry of the wire legend: the run's look it draws (`taken` solid success, `untaken` dashed and faded; left out the plain solid line) and the app's words. */
export interface WireLegendItem {
    readonly run?: "taken" | "untaken"
    readonly label: string
}

export interface WireLegendProps {
    readonly items: readonly WireLegendItem[]
    /** The legend's name for assistive technology ("Đường nối"). */
    readonly label: string
}

/**
 * The small legend of the wires, at the bottom right inside the graph's frame: a 16px stroke and its words. Every road is the one solid line, so the
 * legend only ever explains a run: the road it took (`run: "taken"`, solid success) and the roads it did not take (`run: "untaken"`, dashed). A setup
 * graph shows none.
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
                      { key: `${item.run ?? "plain"}:${item.label}`, className: "starci-graph-wire-legend-item", "data-run": item.run },
                      h("span", { className: "starci-graph-wire-legend-swatch", "data-dashed": item.run === "untaken" ? "true" : undefined, "aria-hidden": true }),
                      item.label,
                  ),
              ),
          )
