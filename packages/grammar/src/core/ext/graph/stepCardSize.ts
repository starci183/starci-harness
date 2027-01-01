import type { LayoutPort } from "./layout.js"
import type { StepCardProps } from "./StepCard.js"
import { hasModeBadge } from "./steps/stateRules.js"
import { stepSlotOf } from "./steps/slots.js"

// How large a step's row is and where its ports stand, as plain functions: no "use client", because a layout computed on the server calls them.

/** Whether a step says its automatic triggers: only when some point at it and the app gives the count its words. */
export const hasTriggers = (text: { readonly triggers?: number; readonly triggerLabel?: (count: number) => string } | undefined): boolean =>
    text?.triggers !== undefined && text.triggers > 0 && text.triggerLabel !== undefined

/**
 * The geometry of a step's card, in graph units (px at zoom 1): one row, never under `height`. The layout chooses the width (`layoutSteps`): `width` on a
 * straight run, `joined` on a run after the branches of one meet again, `branch` in one of two branches, `narrow` in one of three or more and never under
 * `least`. A control step that lists its ways out adds one `row` per way under its `height`.
 */
export const STEP_CARD = { width: 432, joined: 320, branch: 238, narrow: 212, least: 148, height: 60, row: 32 } as const

/** A pill seated on a step's edge: `height` tall and centred on it, so `below` stands outside (the state on the top edge, a shape's triggers on the bottom). */
export const STEP_PILL = { height: 22, below: 11 } as const

/** What a card's size depends on, `StepCardProps`' own fields: a canvas passes the props it draws the card with, its `width` among them. */
export type StepCardText = Pick<StepCardProps, "title" | "subtitle" | "state" | "people" | "mode" | "modeLabels" | "triggers" | "triggerLabel" | "actions" | "isStacked" | "status" | "tags"> & Partial<Pick<StepCardProps, "width">>

/** The parts of a row and the type its words are set in: the 40 tile, the name 14/18 in the medium weight, the line 12/16 and what stands at its end. */
export const STEP_ROW = {
    start: 10,
    end: 14,
    gap: 12,
    pad: 10,
    tile: 40,
    title: { size: 14, weight: 500, line: 18 },
    line: { size: 12, weight: 400, line: 16, gap: 1 },
    /** At the row's end: the space between two things, a chip's insets, a face and what each next one adds. */
    chip: { gap: 8, inset: 20, size: 12, weight: 500, glyph: 20 },
    face: { size: 24, step: 21, most: 3 },
    /** The least room the words keep beside the row's end; with less, or a name of more than two lines there, the end stands on the tile's row and the words under it. */
    words: 72,
    under: 8,
    actions: 40,
    /** What the frame's line and the rounding of a measured width take from a row that must hold its words on one line. */
    slack: 4,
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

/** The room of what stands at a row's end: its state, how it runs, its triggers and its people, a space between each two (0 with none). */
const endWidth = (text: StepCardText, width: TextWidth): number => {
    const { chip, face } = STEP_ROW
    const words = (label: string): number => Math.ceil(width(label, chip.size, chip.weight))
    const parts: number[] = []
    if (text.state !== undefined) parts.push(words(text.state.label) + (text.state.tone === undefined ? 0 : chip.inset))
    if (text.mode !== undefined && text.mode !== "auto" && text.modeLabels !== undefined && hasModeBadge(text)) parts.push(words(text.modeLabels[text.mode]) + chip.inset)
    if (text.triggers !== undefined && text.triggerLabel !== undefined && hasTriggers(text)) parts.push(words(text.triggerLabel(text.triggers)) + chip.inset + chip.glyph)
    if (text.people !== undefined) {
        const count = "placeholder" in text.people ? 1 : text.people.length
        if (count > 0) parts.push(face.size + (Math.min(count, face.most + 1) - 1) * face.step)
    }
    return parts.length === 0 ? 0 : parts.reduce((sum, part) => sum + part, 0) + (parts.length - 1) * chip.gap
}

/** The width a row needs so that its name and its line stand on one line each beside what is at its end. */
export const stepRowWidth = (text: StepCardText, width: TextWidth = stepTextWidth): number => {
    const { start, end, gap, tile, title, line, words, slack } = STEP_ROW
    const atEnd = endWidth(text, width)
    const across = Math.max(words, width(text.title, title.size, title.weight), text.subtitle === undefined ? 0 : width(text.subtitle, line.size, line.weight))
    return start + tile + gap + Math.ceil(across) + (atEnd === 0 ? 0 : atEnd + gap) + end + slack
}

/** How a row lays itself out at its width: the lines its name and its line take, and whether its words stand under the tile (`isStacked`): no room beside its end, or a step beside it has none. */
export interface StepRowLines {
    readonly title: 1 | 2
    readonly line: 0 | 1 | 2
    readonly isStacked: boolean
}

/** The lines a step's words take at its width (`text.width`, else a straight run's), measured in the page's font when there is a page. */
export const stepRowLines = (text: StepCardText, width: TextWidth = stepTextWidth): StepRowLines => {
    const { start, end, gap, tile, title, line, words } = STEP_ROW
    const across = text.width ?? STEP_CARD.width
    const atEnd = endWidth(text, width)
    const beside = across - start - tile - gap - end - (atEnd === 0 ? 0 : atEnd + gap)
    const isStacked = text.isStacked === true || (atEnd > 0 && (beside < words || linesOf(text.title, beside, title.size, title.weight, 3, width) > 2))
    const room = isStacked ? across - 2 * end : beside
    return {
        title: linesOf(text.title, room, title.size, title.weight, 2, width) >= 2 ? 2 : 1,
        line: text.subtitle === undefined ? 0 : (linesOf(text.subtitle, room, line.size, line.weight, 2, width) as 0 | 1 | 2),
        isStacked,
    }
}

/** The height of a step's row: its words beside the tile, never under `STEP_CARD.height`, or, with no room beside its end, under the tile. */
export const stepRowHeight = (text: StepCardText, width: TextWidth = stepTextWidth): number => {
    const lines = stepRowLines(text, width)
    const { pad, tile, title, line, under } = STEP_ROW
    const words = lines.title * title.line + (lines.line === 0 ? 0 : line.gap + lines.line * line.line)
    return Math.max(STEP_CARD.height, 2 * pad + (lines.isStacked ? tile + under + words : Math.max(tile, words)))
}

/**
 * The height a card's frame draws at: its row (`stepRowHeight`), one `STEP_CARD.row` per way out of a control step, and the row of its commands (`actions`).
 * Pass the card's `text` (its props) so the real lines are measured; left out, one line each.
 */
export const stepCardHeight = (rows: number, text?: StepCardText): number =>
    (text === undefined ? STEP_CARD.height : stepRowHeight(text)) + rows * STEP_CARD.row + (text?.actions !== undefined && text.actions.length > 0 ? STEP_ROW.actions : 0)

/** The box of a step that is a row, and whether its words stand under its tile, which the layout then gives every step beside it (`StepNode.box`). */
export interface StepRowBox {
    readonly width: number
    readonly height: number
    readonly isStacked?: boolean
    /** An edit tag stands on its top edge: the layout keeps the road into it long enough for the tag under the road's insert button. */
    readonly hasTag?: boolean
    /** The width at which its words stand on one line each (`stepRowWidth`): the columns of a fork grow towards it where there is room. */
    readonly oneLine?: number
}

/** Whether a step's top edge wears an edit tag (a run state takes the slot first). */
export const hasEditTag = (text: Pick<StepCardText, "status" | "tags"> | undefined): boolean => {
    const slot = stepSlotOf(text)
    return slot !== undefined && slot !== "status"
}

/** The layout box of a card: the width it is given (`text.width`, else a straight run's) by its height (`stepCardHeight`). */
export const stepCardBox = (rows: number, text?: StepCardText): StepRowBox => ({
    width: text?.width ?? STEP_CARD.width,
    height: stepCardHeight(rows, text),
    ...(text === undefined ? {} : { isStacked: stepRowLines(text).isStacked, oneLine: stepRowWidth(text) }),
    ...(hasEditTag(text) ? { hasTag: true } : {}),
})

/** The ports of a card in a top-down step graph, one in and one out: `in` at the top-mid and `out` at the bottom-mid of its box. */
export const stepCardPorts = (rows: number, text?: StepCardText): readonly LayoutPort[] => {
    const { width, height } = stepCardBox(rows, text)
    return [
        { id: "in", side: "NORTH", at: { x: width / 2, y: 0 } },
        { id: "out", side: "SOUTH", at: { x: width / 2, y: height } },
    ]
}
