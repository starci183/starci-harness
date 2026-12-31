/**
 * Pure layout maths for PaneGrid: reads `grid-template-areas` rows and answers, for every named area, which of its
 * start edges touch another pane. The divider is drawn on exactly those edges, so n panes in a row have n-1 lines and
 * none is doubled.
 */

/**
 * A track size by role. `fill`, `fill-2` and `fill-3` share the free space in proportion 1, 2 and 3 (1fr, 2fr, 3fr);
 * `compact`, `standard` and `wide` are the grammar's rail widths; `auto` is the content's size. 0.37.5: `standard` (the aside) is clamp(320px, 26%, 420px) of the grid and
 * `list` (a list pane beside a thread) is clamp(280px, 28%, 360px); the main pane is `fill`. In Core a list is 264 of a window of 1440 beside two panes and 300 beside one.
 */
export type PaneTrack = "auto" | "fill" | "fill-2" | "fill-3" | "compact" | "standard" | "wide" | "list"

const trackCss: Readonly<Record<PaneTrack, string>> = {
    auto: "auto",
    fill: "minmax(0, 1fr)",
    "fill-2": "minmax(0, 2fr)",
    "fill-3": "minmax(0, 3fr)",
    compact: "minmax(var(--starci-core-rail-compact-min), var(--starci-core-rail-compact))",
    standard: "var(--starci-core-pane-aside-track)",
    list: "var(--starci-core-pane-list-track)",
    wide: "minmax(var(--starci-core-rail-wide-min), var(--starci-core-rail-wide))",
}

export const trackToCss = (track: PaneTrack): string => trackCss[track]

/** The tracks of the columns: a list that shares the grid with one pane alone has more room than one of three. */
export const columnsToCss = (columns: ReadonlyArray<PaneTrack>): string =>
    columns.map((track) => track === "list" && columns.length < 3 ? "var(--starci-core-pane-list-pair-track)" : trackToCss(track)).join(" ")

const tracks: ReadonlySet<string> = new Set<PaneTrack>(["auto", "fill", "fill-2", "fill-3", "compact", "standard", "wide", "list"])
export const isPaneTrack = (value: string): value is PaneTrack => tracks.has(value)

const emptyCell = "."

export type PaneEdges = {
    /** A pane sits to the inline-start of this one: the vertical divider is drawn on its start edge. */
    readonly inline: boolean
    /** A pane sits to the inline-end of this one: its end edge faces a divider, else the grid's outer end edge (0.64.23). */
    readonly inlineEnd: boolean
    /** A pane sits above this one: the horizontal divider is drawn on its block-start edge. */
    readonly block: boolean
    /** What the pane's block-end edge faces: the grid's outer bottom edge, or a divider above another pane. */
    readonly blockEnd: "outer" | "divider"
}

export type PaneGridModel = {
    readonly areas: ReadonlyArray<string>
    readonly columns: ReadonlyArray<PaneTrack>
    readonly rows: ReadonlyArray<PaneTrack>
    readonly edges: Readonly<Record<string, PaneEdges>>
}

export const parseAreas = (areas: ReadonlyArray<string>): ReadonlyArray<ReadonlyArray<string>> =>
    areas.map((row) => row.trim().split(/\s+/).filter((cell) => cell !== ""))

const fillTracks = (given: ReadonlyArray<PaneTrack> | undefined, count: number): ReadonlyArray<PaneTrack> =>
    Array.from({ length: count }, (_, index) => given?.[index] ?? "fill")

/**
 * Build the model. `collapsed` names the areas that leave the grid (they became drawers): a column or row that holds
 * only collapsed areas disappears with its track, so the remaining panes close the gap.
 */
export const buildPaneGridModel = (
    areas: ReadonlyArray<string>,
    columns: ReadonlyArray<PaneTrack> | undefined,
    rows: ReadonlyArray<PaneTrack> | undefined,
    collapsed: ReadonlySet<string>,
): PaneGridModel => {
    const matrix = parseAreas(areas)
    const columnCount = matrix.reduce((max, row) => Math.max(max, row.length), 0)
    const allColumns = fillTracks(columns, columnCount)
    const allRows = fillTracks(rows, matrix.length)
    const isGone = (cell: string | undefined) => cell === undefined || collapsed.has(cell)
    const keepColumn = Array.from({ length: columnCount }, (_, c) =>
        collapsed.size === 0 || !matrix.every((row) => isGone(row[c])))
    const keepRow = matrix.map((row) => collapsed.size === 0 || !row.every((cell) => isGone(cell)))
    const kept = matrix
        .filter((_, r) => keepRow[r])
        .map((row) => row.filter((_, c) => keepColumn[c]).map((cell) => (collapsed.has(cell) ? emptyCell : cell)))

    const box = new Map<string, { r0: number; r1: number; c0: number; c1: number }>()
    kept.forEach((row, r) => row.forEach((cell, c) => {
        if (cell === emptyCell) return
        const known = box.get(cell)
        box.set(cell, known === undefined
            ? { r0: r, r1: r, c0: c, c1: c }
            : { r0: Math.min(known.r0, r), r1: Math.max(known.r1, r), c0: Math.min(known.c0, c), c1: Math.max(known.c1, c) })
    }))

    const edges: Record<string, PaneEdges> = {}
    box.forEach(({ r0, r1, c0, c1 }, name) => {
        const left = kept[r0]?.[c0 - 1]
        const right = kept[r0]?.[c1 + 1]
        const above = Array.from({ length: c1 - c0 + 1 }, (_, i) => kept[r0 - 1]?.[c0 + i])
        const below = Array.from({ length: c1 - c0 + 1 }, (_, i) => kept[r1 + 1]?.[c0 + i])
        edges[name] = {
            inline: left !== undefined && left !== emptyCell,
            inlineEnd: right !== undefined && right !== emptyCell,
            block: above.some((cell) => cell !== undefined && cell !== emptyCell),
            blockEnd: below.some((cell) => cell !== undefined && cell !== emptyCell) ? "divider" : "outer",
        }
    })

    return {
        areas: kept.map((row) => row.join(" ")),
        columns: allColumns.filter((_, c) => keepColumn[c]),
        rows: allRows.filter((_, r) => keepRow[r]),
        edges,
    }
}

/** The grammar's pane breakpoints, mobile first: `base` below 48rem (the compact boundary), `medium` from 48rem, `wide` from 70rem. */
export const paneBreakpoints = ["base", "medium", "wide"] as const
export type PaneBreakpoint = typeof paneBreakpoints[number]

/** A value per breakpoint; a missing `medium` or `wide` inherits the next smaller one. */
export type PaneByBreakpoint<T> = {
    readonly base: T
    readonly medium?: T
    readonly wide?: T
}

/** One value for every breakpoint, or one per breakpoint. */
export type PaneResponsive<T> = T | PaneByBreakpoint<T>

const isByBreakpoint = <T>(value: PaneResponsive<T>): value is PaneByBreakpoint<T> =>
    typeof value === "object" && value !== null && !Array.isArray(value) && "base" in value

export const resolvePaneValue = <T>(value: PaneResponsive<T>, breakpoint: PaneBreakpoint): T => {
    if (!isByBreakpoint(value)) return value
    if (breakpoint === "base") return value.base
    if (breakpoint === "medium") return value.medium ?? value.base
    return value.wide ?? value.medium ?? value.base
}

/**
 * The grid model at every breakpoint. A single `areas` with collapsing panes arranges the full grid from `medium` up and,
 * at `base`, the same grid without the collapsed areas (their columns and rows leave with them).
 */
export const buildResponsivePaneGridModels = (
    areas: PaneResponsive<ReadonlyArray<string>>,
    columns: PaneResponsive<ReadonlyArray<PaneTrack>> | undefined,
    rows: PaneResponsive<ReadonlyArray<PaneTrack>> | undefined,
    collapsed: ReadonlySet<string>,
): Readonly<Record<PaneBreakpoint, PaneGridModel>> => {
    const none: ReadonlySet<string> = new Set()
    const dropsAtBase = !isByBreakpoint(areas)
    const model = (breakpoint: PaneBreakpoint) => buildPaneGridModel(
        resolvePaneValue(areas, breakpoint),
        columns === undefined ? undefined : resolvePaneValue(columns, breakpoint),
        rows === undefined ? undefined : resolvePaneValue(rows, breakpoint),
        dropsAtBase && breakpoint === "base" ? collapsed : none,
    )
    return { base: model("base"), medium: model("medium"), wide: model("wide") }
}
