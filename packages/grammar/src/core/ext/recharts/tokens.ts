/**
 * The look of a chart, read from Grammar tokens only: a series is a tone token, grid and axes are the separator and muted text,
 * tick text is the `caption` role. A literal colour or length never appears here (lint `no-literal-look`).
 */

import { GROUP_HUES, type GroupHue } from "../../groupTones.js"

/** The meaning tones a series may take: Grammar's built-in tones. */
export const CHART_TONES = ["default", "accent", "info", "success", "warning", "danger"] as const
/** A meaning tone, or one of the group hues for series and parts that are only different. */
export type ChartTone = (typeof CHART_TONES)[number] | GroupHue

/** The token a tone paints a series with. `default` is the muted text colour: the quiet series. */
export const CHART_TONE_TOKEN: Readonly<Record<ChartTone, string>> = {
    default: "var(--muted)",
    accent: "var(--accent)",
    info: "var(--info)",
    success: "var(--success)",
    warning: "var(--warning)",
    danger: "var(--danger)",
    "group-1": "var(--group-1)",
    "group-2": "var(--group-2)",
    "group-3": "var(--group-3)",
    "group-4": "var(--group-4)",
    "group-5": "var(--group-5)",
}

/** The CSS colour of a tone (a `var()` of its token). An unknown tone from an untyped caller falls back to the accent. */
export const chartToneColor = (tone: ChartTone): string => CHART_TONE_TOKEN[tone] ?? CHART_TONE_TOKEN.accent

/** A tone's soft pair for a mark set back: the tone mixed into the surface. */
export const chartToneSoftColor = (tone: ChartTone): string => `color-mix(in oklab, ${chartToneColor(tone)} 32%, var(--surface))`

/**
 * The fixed order a chart hands tones to series or segments that name none: the group hues, which a map's topics share (core/groupTones.ts), never cycled and
 * never a state colour: a part is not in danger because it is the fourth. `default` (muted) is held back for the folded "Other" segment, so a chart has at
 * most five coloured series plus Other.
 */
export const CHART_CATEGORY_TONES: readonly ChartTone[] = GROUP_HUES

/** The tone of the n-th series or segment that names none (0-based): the categorical order, then the muted tone past its end. */
export const chartCategoryTone = (index: number): ChartTone => CHART_CATEGORY_TONES[index] ?? "default"

/**
 * The quiet colour mode: every bar is one grey and the bar the reader should look at is the ink, so a chart adds no accent of its own and a screen keeps to the 10% accent budget. The grey
 * keeps 3:1 on the surface, for a bar is read and not only seen, and stands far enough from the ink. The muted step is for what is no reading (a part that says nothing).
 */
export const CHART_QUIET_INK = "var(--foreground)"
export const CHART_QUIET_BAR = "color-mix(in oklab, var(--foreground) 45%, var(--surface))"
/** The resting bar when each bar says its own value: the number is the reading, so the bar steps back and the chosen one stands out. */
export const CHART_QUIET_SAID = "color-mix(in oklab, var(--foreground) 18%, var(--surface))"
export const CHART_QUIET_MUTED = "color-mix(in oklab, var(--foreground) 22%, var(--surface))"

/** The corners of a bar in px: top start, top end, bottom end, bottom start. */
export const CHART_BAR_RADIUS: [number, number, number, number] = [6, 6, 2, 2]
/** A bar never grows wider than this, so a chart of few bars stays bars and not blocks. */
export const CHART_BAR_MAX = 56

/** An area's soft fill: its series token at the faded opacity at the top, thinning to none (or to the dimmed opacity when stacked). */
export const CHART_AREA_FILL_TOP = "var(--grammar-opacity-faded)"
export const CHART_AREA_FILL_STACKED_BOTTOM = "var(--grammar-opacity-dimmed)"

/** The gap between two filled marks (donut segments): the surface colour as a 2px stroke. */
export const CHART_MARK_GAP_STROKE = "var(--surface)"

export const CHART_GRID_STROKE = "var(--separator)"
export const CHART_AXIS_STROKE = "var(--separator)"
export const CHART_TEXT_FILL = "var(--muted)"
export const CHART_TEXT_STYLE = {
    fontSize: "var(--grammar-type-caption-size)",
    fontWeight: "var(--grammar-type-caption-weight)",
    lineHeight: "var(--grammar-type-caption-line)",
} as const
