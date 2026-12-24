import type { LayoutPort } from "./layout.js"
import type { StepCardProps } from "./StepCard.js"
import { hasTopChip } from "./steps/slots.js"

// How large a step card is and where its ports stand, as plain functions: no "use client", because a layout computed on the server calls them.

/** Whether a card draws its triggers pill: only when automatic triggers point at the step and the app gives the pill its words. */
export const hasTriggersPill = (text: { readonly triggers?: number; readonly triggerLabel?: (count: number) => string } | undefined): boolean =>
    text?.triggers !== undefined && text.triggers > 0 && text.triggerLabel !== undefined

/**
 * The geometry of the card, in graph units (px at zoom 1), for the canvas's layout (the owner's canvas, 2026-11-27: 196 by 96; the room between cards
 * is `LAYERED_STEP_SPACING`'s): every card is `width` wide, the start node too, and never under `height`; a control step is its 56px head (`head`) plus
 * one `row` per way out, each row the 8px block padding, a 16px line and its 0.5px seam (a switch of three is 152 tall).
 */
export const STEP_CARD = { width: 196, height: 96, head: 56, row: 32 } as const

/**
 * The pills seated on a card's edges (owner 2026-12-02, final): each 18 tall (a 16px caption line and its 1px border), centred on the edge, so `below`
 * (9) stands outside the frame. A status pill moves the head down by `statusDrop` (the tile keeps 4px clear of the pill); a triggers pill reserves `doorRoom`
 * inside the frame's bottom, and the card's way out leaves below it (`stepCardPorts`).
 */
export const STEP_PILL = { height: 18, below: 9, statusDrop: 6, triggersRoom: 12 } as const

/**
 * The text a card's height depends on (`StepCardProps`' own fields, so a canvas passes the props it draws the card with): the kind line, the name (up to
 * two lines), the description (`subtitle`, up to two lines) and the mode badge, which stands on a line of its own under the description.
 */
export type StepCardText = Pick<StepCardProps, "title" | "subtitle" | "kindLabel" | "mode" | "modeLabels" | "status" | "tags" | "tagLabels" | "triggers" | "triggerLabel" | "actions">

/** The lines a plain card draws: its kind line (0 or 1), its name (1 or 2), its description (0 to 2) and whether its mode badge takes a line. */
export interface StepCardLines {
    readonly kind: 0 | 1
    readonly title: 1 | 2
    readonly description: 0 | 1 | 2
    readonly badge: boolean
}

/**
 * The type the card's words are set in, read by the measure (`src/common/ramps.css`): the name in `label.item` (14/20, medium), the kind line in
 * `caption` (12/16), the description 12/17 in the secondary ink, and the room each has across: the name and the description share the column beside the
 * 40 tile (196 less the 12px insets, the tile, the 8px gap and the 1px border each side). The mode badge stands on a footer row of its own, 8px under.
 */
const STEP_CARD_TYPE = {
    title: { size: 14, weight: 500, line: 20, across: 122 },
    description: { size: 12, weight: 400, line: 17, across: 122 },
    kind: { line: 16 },
    badge: { line: 16, gap: 8 },
    /** The footer row under actions: the 32px ghost icon button (`IconButton size="sm"`). */
    actions: { line: 32 },
    gap: 4,
    inset: 8,
    tile: 40,
} as const

/** The width of a run of words in px: the page's own font through a canvas, or about 0.55em a character where there is no canvas (a server, jsdom). */
export type TextWidth = (text: string, size: number, weight: number) => number

let stepCanvas: CanvasRenderingContext2D | null | undefined
export const stepTextWidth: TextWidth = (text, size, weight) => {
    const estimate = text.length * size * 0.55
    if (typeof document === "undefined" || navigator.userAgent.includes("jsdom")) return estimate
    try {
        stepCanvas ??= document.createElement("canvas").getContext("2d")
    } catch {
        stepCanvas = null
    }
    if (stepCanvas === null) return estimate
    const family = getComputedStyle(document.querySelector(".grammar-common-root") ?? document.body).fontFamily
    stepCanvas.font = `${String(weight)} ${String(size)}px ${family}`
    return stepCanvas.measureText(text).width
}

/** How many lines words take at a width, wrapped at spaces the way the browser does (a word longer than the line takes a line of its own), at most `most`. */
export const linesOf = (text: string, across: number, size: number, weight: number, most: number, width: TextWidth): number => {
    const words = text.trim().split(/\s+/u).filter((word) => word !== "")
    if (words.length === 0) return 0
    let lines = 1
    let line = ""
    for (const word of words) {
        const next = line === "" ? word : `${line} ${word}`
        if (line !== "" && width(next, size, weight) > across) {
            lines += 1
            line = word
        } else line = next
        if (lines > most) return most
    }
    return Math.min(lines, most)
}

/** The lines a plain card's words take (measured in the page's font when there is a page), so its height is the real one. */
export const stepCardLines = (text: StepCardText, width: TextWidth = stepTextWidth): StepCardLines => {
    const { title, description } = STEP_CARD_TYPE
    const badge = text.mode !== undefined && text.mode !== "auto" && text.modeLabels !== undefined
    return {
        kind: text.kindLabel === undefined || text.kindLabel === "" ? 0 : 1,
        title: linesOf(text.title, title.across, title.size, title.weight, 2, width) >= 2 ? 2 : 1,
        description: text.subtitle === undefined ? 0 : (linesOf(text.subtitle, description.across, description.size, description.weight, 2, width) as 0 | 1 | 2),
        badge,
    }
}

/**
 * The height a card's frame draws at, never less than 96 (`STEP_CARD.height`):
 * - a plain card: 8px (14 under a top chip, the status or the edit tag, `STEP_PILL.statusDrop`), then the taller of the 40 tile and its column (the kind line, the name's one or
 *   two lines, and after 4px the description's one or two 17px lines), then the footer row of the mode badge (8px under, 16 tall) when it has one, then
 *   8px (20 over a triggers pill, `STEP_PILL.triggersRoom`, drawn only when `triggers` > 0);
 * - a control step: its 56px head plus one 32px row per way out (6px more under a top chip), then its mode badge's footer row (32) when it has one.
 * Pass the card's `text` (its props) so the real line counts are measured; left out, one line each (96 tall).
 */
export const stepCardHeight = (rows: number, text?: StepCardText): number => {
    const drop = hasTopChip(text) ? STEP_PILL.statusDrop : 0
    const pillRoom = hasTriggersPill(text) ? STEP_PILL.triggersRoom : 0
    const hasBadge = text?.mode !== undefined && text.mode !== "auto" && text.modeLabels !== undefined
    const hasActions = text?.actions !== undefined && text.actions.length > 0
    // The footer row is as tall as what it holds: the 32 action buttons, else the 16 mode badge.
    const footLine = hasActions ? STEP_CARD_TYPE.actions.line : hasBadge ? STEP_CARD_TYPE.badge.line : 0
    // A control step's footer row stands under its rows (8px over and under its line), never in a corner (rule 3).
    if (rows > 0) return Math.max(STEP_CARD.height, STEP_CARD.head + drop + rows * STEP_CARD.row + (footLine > 0 ? STEP_CARD_TYPE.badge.gap * 2 + footLine : 0) + pillRoom)
    if (text === undefined) return STEP_CARD.height
    const lines = stepCardLines(text)
    const { inset, gap, kind, title, description, badge, tile } = STEP_CARD_TYPE
    const column = lines.kind * kind.line + lines.title * title.line + (lines.description === 0 ? 0 : gap + lines.description * description.line)
    const foot = footLine > 0 ? badge.gap + footLine : 0
    return Math.max(STEP_CARD.height, inset + drop + Math.max(tile, column) + foot + inset + pillRoom)
}

/**
 * The layout box of a card: its frame (`stepCardHeight`) and, under a triggers pill, the pill's half that stands below the frame (`STEP_PILL.below`), so the
 * next step keeps clear of it. Lay the node out at this box and draw the frame at `stepCardHeight` at its top.
 */
export const stepCardBox = (rows: number, text?: StepCardText): { readonly width: number; readonly height: number } => ({
    width: STEP_CARD.width,
    height: stepCardHeight(rows, text) + (hasTriggersPill(text) ? STEP_PILL.below : 0),
})

/**
 * The ports of a plain card in a top-down step graph (owner 2026-12-18, rules 1, 2 and 4: one in, one out): `in` at the top-mid; `out` at the bottom-mid of
 * its box, which under a triggers pill is the pill's bottom (the pill is centred on the bottom border and half of it stands below the frame), so the wire
 * starts at the pill's bottom, never beside or through it; with no pill it is the middle of the bottom border, where `StepWire` draws its hollow start dot.
 */
export const stepCardPorts = (rows: number, text?: StepCardText): readonly LayoutPort[] => {
    const { width, height } = stepCardBox(rows, text)
    return [
        { id: "in", side: "NORTH", at: { x: width / 2, y: 0 } },
        { id: "out", side: "SOUTH", at: { x: width / 2, y: height } },
    ]
}
