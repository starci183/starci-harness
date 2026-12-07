"use client"

import { createElement as h, type KeyboardEvent, type MouseEvent, type ReactElement } from "react"
import { STEP_CARD_DASH, type StepCardRowTone } from "../StepCard.js"
import { PLUS_PATH } from "../steps/glyphs.js"
import { measureLabel } from "./canvas.js"
import { roundedPath } from "./StepEdge.js"
import { stepStateTone } from "../steps/state.js"
import type { InlineStatusState } from "../../../leaf/InlineStatus/index.js"

/**
 * THE WIRE of a workflow step graph (owner, "Bổ sung 3: đường nối" and the approved canvas, 2026-11-27). One look for every app, drawn once here:
 *
 * - **Ends.** A wire leaves and enters a card only at the middle of one of its four sides (a control step's row: the middle of that row on the right edge).
 *   It starts with a hollow dot (`WIRE.dot` radius, on the surface, ringed in the wire's colour) whose centre is ON the source's border, and ends with an
 *   open V (`WIRE.arrow` long, stroke only, the wire's colour and width) whose point touches the target's border: never inside it, never short of it.
 * - **Words only on a case or a branch, ON the line** (owner 2026-12-02, decision 3). A wire out of a card's row carries none (the row names it). A wire
 *   that leaves a split or fork bar, or a shape's side (an if's no, a wait's timeout), carries its words (`label`) as a small bordered pill CENTRED on the
 *   line (`WIRE.pill`: the surface fill and a 1px border, so the pill hides the line behind it), never floating beside it: on the middle of the first
 *   segment long enough to hold it, else of the longest segment. The way the run took says them bold after the check icon inside the pill.
 * - **One look: a solid 2px line in the secondary text colour** (owner 2026-12-02, final: "every edge solid, the kind on a pill on the line"). Every
 *   wire is the graph's line colour (`--muted`) with a clear open V, whatever its row's `tone` or its `road`: what a road means is said by its words on the
 *   line, never by dashes or a colour. Dashes mean ONE thing: in a run, a road the run did not take (`run: "untaken"`, dashed `STEP_CARD_DASH` and faded);
 *   the road it took is solid in the success tone. The stroke is never set inline, so the run's colour always wins.
 * - **Insert, only when editable** (owner 2026-12-02, decision 5). An `editable` wire with an `id` draws a round bordered "+" button (`WIRE.insert`, the
 *   Heroicons plus) at the middle of its line (the middle of its longest segment the pill leaves free); a press, Enter or Space fires `onInsert(id)` and
 *   the app inserts a step there. Its words for assistive technology are the app's (`insertLabel`). A read-only wire draws no button.
 */
export const WIRE = { dot: 4, arrow: 10, corner: 10, width: 2, pill: { height: 20, pad: 8, check: 12, gap: 4 }, insert: 20, room: 8 } as const

type Point = { readonly x: number; readonly y: number }

export interface StepWireProps {
    /** The route from the source's border to the target's border, in the canvas frame (orthogonal: each run across or down). */
    readonly points: readonly Point[]
    /** The row's tone of a wire out of a control step's row, kept on the wire as `data-tone` for the app's hooks; it never changes the look. */
    readonly tone?: StepCardRowTone
    /** A wire the run went along (solid, success green), or one it did not take (dashed, faded). Left out, the plain solid line. */
    readonly run?: "taken" | "untaken"
    /**
     * The state of the step this wire leads to, in a run (owner 2026-12-07: "lúc đang chạy đường nối phải theo màu node"): a taken wire takes that step's
     * tone (`stepStateTone`), so the road into a running step is the info blue of its outline, into a step waiting on approval the warning tone, into a
     * failed one danger, into a done one success green. Left out, a taken wire is success green.
     */
    readonly toward?: InlineStatusState
    /** `timeout`: a wait ran out, or an until loop hit its limit (`exhausted`), kept as `data-road`; the look is the plain line, its words say it. */
    readonly road?: "timeout"
    /** The case's or branch's words, the app's ("Khách VIP", "quá hạn"), in a pill centred on the line; on a taken wire bold after a check. */
    readonly label?: string
    /**
     * The middle of the words' box where the layout put it (an inline ELK label, `Route.label`): the pill is centred there, in the room ELK reserved for it.
     * Left out, the pill stands on the middle of the first segment long enough to hold it.
     */
    readonly labelAt?: Point
    /**
     * `false`: the wire joins a trunk (`Route.end` `join`, a step graph's edges into one in-port) and draws no V of its own; the trunk's first wire
     * carries the one arrow. Default `true`.
     */
    readonly arrow?: boolean
    /** The wire's id (the app's edge id), given back by `onInsert`. */
    readonly id?: string
    /** The edit view: the "+" insert button at the middle of the line. Left out, read-only: no button. */
    readonly editable?: boolean
    /** Fires with the wire's `id` when its "+" is pressed (click, Enter or Space): the app inserts a step on this wire. */
    readonly onInsert?: (edgeId: string) => void
    /** The insert button's words for assistive technology, the app's ("Thêm bước vào đây"). */
    readonly insertLabel?: string
    /** An extra class on the wire's group (the app's own hooks). */
    readonly className?: string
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

/**
 * Where a wire's pill and insert button stand: the pill on the middle of the first segment long enough to hold it (its extent along the segment and
 * `WIRE.room` each side), else of the longest; the button on the middle of the longest other segment that holds it, else on the pill's segment half way
 * between the pill's far end and the segment's end (or its middle when the wire has no words).
 */
const placesOf = (points: readonly Point[], pill: { readonly width: number; readonly height: number } | undefined): { readonly pill?: Point; readonly insert?: Point } => {
    const segments = segmentsOf(points)
    const extent = (segment: Segment, box: { readonly width: number; readonly height: number }): number => (segment.across ? box.width : box.height)
    const pillAt = pill === undefined ? undefined : (segments.find((segment) => segment.length >= extent(segment, pill) + 2 * WIRE.room) ?? longest(segments))
    const free = longest(segments.filter((segment) => segment !== pillAt && segment.length >= WIRE.insert + 2 * WIRE.room))
    const host = free ?? pillAt ?? longest(segments)
    const insert =
        host === undefined
            ? undefined
            : host !== pillAt || pill === undefined
              ? along(host, 0.5)
              : // The pill holds the middle of the segment; the button stands half way between the pill's far end and the segment's end.
                along(host, (0.5 + extent(host, pill) / 2 / host.length + 1) / 2)
    return { ...(pillAt === undefined ? {} : { pill: along(pillAt, 0.5) }), ...(insert === undefined ? {} : { insert }) }
}

/**
 * One wire, as SVG inside an xyflow edge (or any SVG): the rounded orthogonal line, the hollow start dot centred on the source's border and the open V
 * whose point touches the target's border. The line stops where the V's stroke starts, so the two never overlap into a blob. Its words are a pill on the
 * line; an editable wire adds its "+" insert button.
 */
export const StepWire = ({ points, tone, run, toward, road, label, labelAt, arrow = true, id, editable, onInsert, insertLabel, className }: StepWireProps): ReactElement | null => {
    const first = points[0]
    const end = points[points.length - 1]
    const before = [...points].reverse().find((point) => end !== undefined && (point.x !== end.x || point.y !== end.y))
    if (first === undefined || end === undefined || before === undefined) return null
    const dir = { x: Math.sign(end.x - before.x), y: Math.sign(end.y - before.y) }
    // The V's point sits half its stroke short of the border, so the drawn point (a round join) touches it; the line ends there too.
    const inset = arrow ? WIRE.width / 2 : 0
    const tip = { x: end.x - dir.x * inset, y: end.y - dir.y * inset }
    const line = [...points.slice(0, -1), tip].map((point) => [point.x, point.y] as const)
    // Every wire is solid; only a road the run did not take is dashed. The stroke stays the stylesheet's (`--starci-graph-wire-stroke`): the line colour or the run's.
    const style = run === "untaken" ? { strokeDasharray: STEP_CARD_DASH } : undefined
    const words = label === undefined || label === "" ? null : label
    // A taken case's words follow the Heroicons check (a 12px path, never a typed character) inside the pill.
    const taken = words !== null && run === "taken"
    const size = words === null ? undefined : pillSize(words, taken)
    const canInsert = editable === true && id !== undefined
    const places = placesOf(points, size)
    const angle = (Math.atan2(dir.y, dir.x) * 180) / Math.PI
    const insert = (): void => {
        if (id !== undefined) onInsert?.(id)
    }
    return h(
        "g",
        { className: className === undefined ? "starci-graph-wire" : `starci-graph-wire ${className}`, "data-tone": tone, "data-run": run, "data-toward": run === "taken" && toward !== undefined ? stepStateTone(toward) : undefined, "data-road": road, "data-wire": id },
        h("path", { className: "starci-graph-wire-line", d: roundedPath(line, WIRE.corner), ...(style === undefined ? {} : { style }) }),
        h("circle", { className: "starci-graph-wire-dot", cx: first.x, cy: first.y, r: WIRE.dot }),
        arrow
            ? h(
                  "g",
                  { transform: `translate(${String(tip.x)} ${String(tip.y)}) rotate(${String(angle)})` },
                  h("path", { className: "starci-graph-wire-arrow", d: `M${String(-WIRE.arrow)} ${String(-WIRE.arrow / 2)}L0 0L${String(-WIRE.arrow)} ${String(WIRE.arrow / 2)}` }),
              )
            : null,
        words === null || size === undefined || (labelAt ?? places.pill) === undefined ? null : wirePill(words, taken, size, labelAt ?? places.pill ?? first),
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
                  // The Heroicons plus, its 24 frame scaled to 12px and centred on the button.
                  h("path", { className: "starci-graph-wire-insert-plus", d: PLUS_PATH, transform: "translate(-6 -6) scale(0.5)" }),
              ),
    )
}

/** A wire's pill centred on `at`: the surface fill and a 1px border round the words, the check before them on a taken wire. */
const wirePill = (words: string, taken: boolean, size: { readonly width: number; readonly height: number; readonly text: number }, at: Point): ReactElement => {
    const { pad, check, gap } = WIRE.pill
    const left = at.x - size.width / 2
    const textX = left + pad + (taken ? check + gap : 0)
    return h(
        "g",
        { className: "starci-graph-wire-words" },
        h("rect", { className: "starci-graph-wire-pill", x: left, y: at.y - size.height / 2, width: size.width, height: size.height, rx: size.height / 2, ry: size.height / 2 }),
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
