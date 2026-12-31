/**
 * The first view of every graph mode, on every screen alike: fitted. The whole graph is visible, centred in the frame
 * inside the insets (the zoom buttons' room), at 100% or less, never enlarged. Only a graph that would need less than the least zoom is shown at that zoom: at its start
 * while its focus (the running step, the heaviest bubble or the app's `focusId`) stands in view there, else centred on that focus, its start never further in than the inset.
 *
 * A phone screen is the exception (canvas.ts): words nobody can read say nothing, so it never opens under 85%, opens on the focus and is panned; the fit button still shows the whole graph.
 */

/** The least zoom the first view fits to (xyflow's own least zoom of the graphs). */
export const LEAST_FIT = 0.1

/** A box in graph units. */
export interface ViewRect {
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
}

/** The room kept round the graph at the first view: at the foot the zoom buttons. */
export interface ViewInsets {
    readonly top: number
    readonly right: number
    readonly bottom: number
    readonly left: number
}

export interface OpenView {
    readonly x: number
    readonly y: number
    readonly zoom: number
}

/** One axis of the graph on the frame, in screen pixels: the frame, the room kept before and after the graph, and the graph's own start and size. */
interface Axis {
    readonly frame: number
    readonly lead: number
    readonly trail: number
    readonly start: number
    readonly size: number
}

/** The translation of one axis: the graph centred in the room, or, larger than it, `focus` centred there while the graph's start is never further in than `lead` (no empty canvas before it). */
const axis = ({ frame, lead, trail, start, size }: Axis, focus: { readonly start: number; readonly size: number } | undefined): number => {
    const room = frame - lead - trail
    if (size <= room) return lead + (room - size) / 2 - start
    if (focus === undefined) return lead - start
    return Math.min(lead - start, lead + room / 2 - focus.start - focus.size / 2)
}

/** Across, a graph wider than the room opens at its start as long as its focus stands wholly in view there, so its first branch is whole; only a focus further on is centred. */
const across = (line: Axis, focus: { readonly start: number; readonly size: number } | undefined): number => {
    const atStart = line.lead - line.start
    const isWider = line.size > line.frame - line.lead - line.trail
    return isWider && focus !== undefined && focus.start + focus.size + atStart <= line.frame - line.trail ? atStart : axis(line, focus)
}

/** How a graph opens: the least zoom it fits to (`LEAST_FIT` by default), and whether it fits its width only (a tall flow then scrolls down from its focus);
 * `leastWide` lets a graph too wide for `least` open under it, whole in width, down to that zoom, and `leastWhole` one that is then whole both ways. */
export interface OpenFit {
    readonly least?: number
    readonly widthOnly?: boolean
    readonly leastWide?: number
    readonly leastWhole?: number
}

/**
 * The fitted view of `bounds` in a `frame` (screen pixels): the whole graph, centred, at 100% or less; at its start or centred on `focus` when it does not fit at the
 * least zoom (`fit.least`, `LEAST_FIT` by default). With `fit.widthOnly` (a flow) it fits the frame's width and lets a tall graph run on below, panned from its focus,
 * so a long flow keeps readable cards instead of shrinking to fit its height.
 */
export const openView = (frame: { readonly width: number; readonly height: number }, bounds: ViewRect, focus: ViewRect | undefined, insets: ViewInsets, fit: OpenFit = {}): OpenView => {
    const wide = (frame.width - insets.left - insets.right) / Math.max(1, bounds.width)
    const tall = (frame.height - insets.top - insets.bottom) / Math.max(1, bounds.height)
    const least = fit.least ?? LEAST_FIT
    const whole = Math.min(wide, tall)
    const isNear = whole < least && whole >= (fit.leastWhole ?? least)
    const floor = isNear ? whole : wide < least && wide >= (fit.leastWide ?? least) ? wide : least
    const zoom = Math.max(floor, Math.min(1, fit.widthOnly === true ? wide : whole))
    const scaled = (value: number): number => value * zoom
    return {
        x: across(
            { frame: frame.width, lead: insets.left, trail: insets.right, start: scaled(bounds.x), size: scaled(bounds.width) },
            focus === undefined ? undefined : { start: scaled(focus.x), size: scaled(focus.width) },
        ),
        y: axis(
            { frame: frame.height, lead: insets.top, trail: insets.bottom, start: scaled(bounds.y), size: scaled(bounds.height) },
            focus === undefined ? undefined : { start: scaled(focus.y), size: scaled(focus.height) },
        ),
        zoom,
    }
}
