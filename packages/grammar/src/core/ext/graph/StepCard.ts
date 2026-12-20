"use client"

import { createElement as h, type ReactElement, type ReactNode } from "react"
import { Icon, IconButton, IconTile, InlineStatus, Text, type IconSource, type TileActivity } from "../../index.js"
import { EdgeSlotContext } from "../../edgeSlotContext.js"
import { Badge } from "../../leaf/Badge/index.js"
import type { IconTileTone } from "../../leaf/IconTile/index.js"
import type { LayoutPort } from "./layout.js"
import { TRIGGER_KIND_ICONS } from "./steps/glyphs.js"
import { hasTopChip, modeChip, stepStateTone, topSlot, type StepEditTag, type StepEditTagLabels, type StepRunStatus } from "./steps/state.js"

/**
 * What a step of a workflow is, which picks the glyph of its tile (`STEP_CARD_KINDS`; the tile itself is neutral, the owner's one colour, 2026-12-01).
 * A trigger is NO step (owner 2026-12-02, final): every step is a door a run may enter with its input; the automatic triggers that point at a step are
 * its `triggers` pill, never a card or a shape of
 * their own.
 * - `action` does a step; `ai` asks a model; `wait` waits for an event or a time; `approval` waits for a person;
 *   `code` runs the workspace's own code; `end` closes a path.
 * - The control steps draw their ways out as rows (`rows`): `branch` (an if with exactly two rows, or a switch with three or more, the last one the
 *   "else"), `loop` (three rows: the body, the stop condition, the limit) and `parallel` (one row per branch that runs at the same time); `join` is the
 *   step the branches of a parallel meet at.
 */
export const STEP_CARD_KINDS = ["action", "ai", "wait", "branch", "approval", "code", "end", "loop", "parallel", "join"] as const
export type StepCardKind = (typeof STEP_CARD_KINDS)[number]

/**
 * How a step runs, the owner's four modes. `auto` draws no badge (the default needs no word); `ask` ("ask first") is amber, `studio` (a person works it in
 * the studio) purple, `manual` (the person does it by hand) grey. The words are the app's (`modeLabels`).
 */
export type StepCardMode = "auto" | "ask" | "studio" | "manual"

/** The words of the three modes that carry a badge, in the app's language. */
export type StepCardModeLabels = Readonly<Record<Exclude<StepCardMode, "auto">, string>>

/**
 * What a row's way out means. Every tone draws the ONE solid line (`STEP_CARD_EDGE`, owner 2026-12-02, final): a road's meaning is its words, and colour
 * and dashes are left to the run's state.
 * - `main` the main road (solid); `warning` a road that needs care; `else` the road when nothing else matches, a timeout or the limit of a loop;
 * - `back` a loop's body, whose last step returns to the loop; `stop` a loop's stop condition;
 * - `branch` one branch of a parallel step.
 */
export const STEP_CARD_ROW_TONES = ["main", "warning", "else", "back", "stop", "branch"] as const
export type StepCardRowTone = (typeof STEP_CARD_ROW_TONES)[number]

/**
 * Where the run is at a row, during a run or its replay:
 * - `taken` the run went this way: the row lights up (its dot and words in the tone, a soft ground);
 * - `dimmed` the run reached the step and went another way: the row fades;
 * - `done`, `running` and `error` a parallel branch's own state, shown at the row's end with its word (`stateLabel`).
 * Left out, the row is drawn plain.
 */
export type StepCardRowState = "taken" | "dimmed" | "done" | "running" | "error"

/** One way out of a control step: its words (the condition, "còn lại · Gửi nhắc"), its tone and, in a run, its state. */
export interface StepCardRow {
    readonly id: string
    readonly label: string
    readonly tone: StepCardRowTone
    readonly state?: StepCardRowState
    /** The word of `done`, `running` or `error` (the app's: "Xong", "Lỗi"), read after the label. */
    readonly stateLabel?: string
}

/** Whether a card draws its triggers pill: only when automatic triggers point at the step and the app gives the pill its words. */
export const hasTriggersPill = (text: { readonly triggers?: number; readonly triggerLabel?: (count: number) => string } | undefined): boolean =>
    text?.triggers !== undefined && text.triggers > 0 && text.triggerLabel !== undefined

/**
 * Where a run is at a step: the run states of the subject tile (`TileActivity`, looks in `TILE_ACTIVITY_LOOK`): `running` the info soft pair, still (the
 * status chip's glyph is the one that turns), `needsYou` warning (pulsing), `ask` pink, `pending`, `expired` (dimmed), `stopped` and `idle` neutral, `done` success, `error` danger.
 */
export type StepCardActivity = TileActivity

/**
 * One action of a step card (A21, item 4: the editor's own commands on a step, "Sửa", "Xoá", "Chạy thử"): a ghost icon button in the card's footer row,
 * before the mode badge. Its press never presses the card or drags the canvas. The words are the app's and become the button's accessible name.
 */
export interface StepCardAction {
    readonly id: string
    readonly label: string
    readonly source: IconSource
    readonly onPress: () => void
    readonly isDisabled?: boolean
}

export interface StepCardProps {
    readonly kind: StepCardKind
    /**
     * Where the run is at this step (owner 2026-12-01: colour is run STATE only). Given, the card's tile takes the state's soft pair
     * (`IconTile activity`; a running tile is still); left out (a definition graph, or a step the run has not reached), the tile is neutral like every other card's.
     */
    readonly activity?: StepCardActivity
    /**
     * The small muted line over the name that says what kind of step it is, in the app's words ("Hành động", "AI", "Chờ sự kiện", "Kết thúc"). A control
     * step (with `rows`) draws none: its subtitle says its kind and its count of ways.
     */
    readonly kindLabel?: string
    /**
     * The step's name in the medium weight: up to two lines, then cut with an ellipsis (the full name is its tooltip). A control step's name is one line
     * (its head is fixed). The card's height follows the lines it really takes: size its frame with `stepCardHeight(rows, props)`.
     */
    readonly title: string
    /**
     * What the step does, in the secondary ink (12/17, muted) in the name's column beside the tile ("VietQR · 40% giá · mã lịch"): it wraps, up to two
     * lines, then an ellipsis; it never leaves the card. For a control step it sits under the name in the head, one line, and says its kind and count of
     * ways ("Nếu · 2 đường").
     */
    readonly subtitle?: string
    /**
     * The run's state at this step (owner 2026-12-02, final): a bordered pill seated on the card's top edge, the state's glyph and the app's words ("Xong ·
     * <1s"), a 1px border in the state's tone on the surface (the look of the edge-label pills); the head moves down so the tile keeps 4px clear of it.
     */
    readonly status?: StepRunStatus
    /**
     * The editor's edit tags of the step (`problem` "Có lỗi", `changed` "Đã đổi", `new` "Mới"): the card shows ONE, by that priority, in the same centred
     * top slot as the run status (owner 2026-12-18, rule 7: the top slot is the node's only badge slot; no badge sits in a corner). `status` wins.
     */
    readonly tags?: readonly StepEditTag[]
    /** The words of the edit tags, the app's. Required to draw a tag. */
    readonly tagLabels?: StepEditTagLabels
    /**
     * How many automatic triggers point at this step (owner 2026-12-02, final: every step is a door a run may enter with its input; events, schedules,
     * webhooks, room commands, declared agent tags; the manual run is never counted). Above 0, a short bordered pill CENTRED on the bottom edge
     * and straddling it (owner 2026-12-18, rule 2), mirroring the status pill; the way out leaves the pill's bottom (`stepCardPorts`): the bolt and the app's words (`triggerLabel(n)`, "3 trigger"). 0 or left out: nothing.
     */
    readonly triggers?: number
    /** The triggers pill's words for the count, the app's (`(n) => \`${n} trigger\``). Required to draw the pill. */
    readonly triggerLabel?: (count: number) => string
    /** Fires when the triggers pill is pressed (click, Enter or Space): the app opens its drawer with each trigger. Its press never presses the card. */
    readonly onTriggersPress?: () => void
    /** The step's own glyph, over the kind's (a node's package icon). */
    readonly icon?: IconSource
    /** How the step runs; `auto` or left out draws no badge. */
    readonly mode?: StepCardMode
    /** The words of the mode badge. Required to draw one. */
    readonly modeLabels?: StepCardModeLabels
    /** The ways out of a control step (`branch`, `loop`, `parallel`), one row each, in order; the last row of a branch is its "else". */
    readonly rows?: readonly StepCardRow[]
    /**
     * The output port of a row: the app's handle (an xyflow `Handle` with the row's id), drawn on the card's right edge at the row's middle, so each row's
     * edge leaves from its own row. The card itself draws no handle: the canvas that holds it owns them.
     */
    readonly renderPort?: (row: StepCardRow, index: number) => ReactNode
    /**
     * The step's own commands (A21), ghost icon buttons in the footer row before the mode badge; the row takes the button's height
     * (`stepCardHeight` counts it). Left out or empty, the card draws none.
     */
    readonly actions?: readonly StepCardAction[]
}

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

/**
 * The one line colour of a step graph's wire, the secondary text colour (`--muted`, owner 2026-12-02, final: "solid 2px, the secondary text colour"),
 * for a canvas that strokes its own edges. `StepWire` never sets it inline: its stylesheet draws the same colour and turns a taken wire green, so the
 * run's state always wins.
 */
export const STEP_CARD_LINE = "var(--muted)"

/**
 * The look of the edge that leaves a row's port, for a canvas that strokes its own edges: ONE solid line for every tone (owner 2026-12-02, final). A
 * road's meaning is its words on the line; a dash only ever says a road the run did not take (`STEP_CARD_DASH`).
 */
export const STEP_CARD_EDGE: Readonly<Record<StepCardRowTone, { readonly stroke: string; readonly dashed: boolean }>> = {
    main: { stroke: STEP_CARD_LINE, dashed: false },
    warning: { stroke: STEP_CARD_LINE, dashed: false },
    else: { stroke: STEP_CARD_LINE, dashed: false },
    back: { stroke: STEP_CARD_LINE, dashed: false },
    stop: { stroke: STEP_CARD_LINE, dashed: false },
    branch: { stroke: STEP_CARD_LINE, dashed: false },
}

/** The dashes of a road the run did not take, the one dashed line of a step graph (a `stroke-dasharray`). */
export const STEP_CARD_DASH = "6 4"

/**
 * The tile tone of each kind on a definition graph: neutral (the gray soft pair) for EVERY kind (owner 2026-12-01, "chốt 1 màu thôi"). A kind is told
 * by its glyph (`STEP_CARD_GLYPHS`) and its kind line, never by a colour; a colour on the tile only ever says where a run is (`StepCardProps.activity`).
 */
export const STEP_CARD_KIND_TONE: Readonly<Record<StepCardKind, IconTileTone>> = {
    action: "neutral",
    ai: "neutral",
    wait: "neutral",
    branch: "neutral",
    approval: "neutral",
    code: "neutral",
    end: "neutral",
    loop: "neutral",
    parallel: "neutral",
    join: "neutral",
}

/** A Heroicons-24-outline-style glyph: one or more paths, stroke 1.5, round ends. */
const glyph =
    (...paths: readonly string[]): IconSource =>
    (props) =>
        h(
            "svg",
            { ...props, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" },
            ...paths.map((d, index) => h("path", { key: index, d })),
        )

/** The glyph of each kind, used when the app gives the step no icon of its own. */
export const STEP_CARD_GLYPHS: Readonly<Record<StepCardKind, IconSource>> = {
    action: glyph("M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.347a1.125 1.125 0 0 1 0 1.972l-11.54 6.347a1.125 1.125 0 0 1-1.667-.986V5.653Z"),
    ai: glyph("M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 0 0-3.09 3.09Z", "M18.259 8.715 18 9.75l-.259-1.035a3.375 3.375 0 0 0-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 0 0 2.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 0 0 2.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 0 0-2.456 2.456Z"),
    wait: glyph("M12 6v6h4.5", "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"),
    branch: glyph("M7.5 21 3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5"),
    approval: glyph("M15 9h3.75M15 12h3.75M15 15h3.75M4.5 19.5h15a2.25 2.25 0 0 0 2.25-2.25V6.75A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25v10.5A2.25 2.25 0 0 0 4.5 19.5Z", "M9.75 9.75a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z", "M5.25 15.75c.4-1.3 1.6-2.25 3-2.25s2.6.95 3 2.25"),
    code: glyph("M17.25 6.75 22.5 12l-5.25 5.25m-10.5 0L1.5 12l5.25-5.25m7.5-3-4.5 16.5"),
    end: glyph("M9 12.75 11.25 15 15 9.75", "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"),
    loop: glyph("M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99"),
    parallel: glyph("M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5"),
    join: glyph("M3.75 6.75h4.5l4.5 5.25-4.5 5.25h-4.5", "M12.75 12h7.5m0 0-3-3m3 3-3 3"),
}

/**
 * How long a step's flash lasts (`isFlashing`, the frame's `flash`), in ms: a jump landed on it (owner 2026-12-02, final, "flash its frame ~1.2s"). The app
 * sets the flag when it pans to the target and clears it after this long; the outline pulses once in the accent.
 */
export const STEP_FLASH_MS = 1200

/**
 * The frame a canvas draws round a card in a run (owner 2026-12-02, final): its class and the state it paints, so the card's border and its status pill
 * say one state in one colour: done a success border, error a danger border, running info, waiting warning, a step the run has not reached (`notRun`) a
 * dashed neutral border; left out (the setup view), the plain border. `flash` pulses the frame once in the accent (`STEP_FLASH_MS`): a jump landed on it.
 * Spread it on the frame element (`starci-step-frame` draws the 1px border itself).
 */
export const stepCardFrame = (
    status?: StepRunStatus,
    flash?: boolean,
    facts?: StepCardFrameFacts,
): {
    readonly className: string
    readonly "data-tone"?: string
    readonly "data-state"?: string
    readonly "data-flash"?: string
    readonly "data-selected"?: string
    readonly "data-dimmed"?: string
    readonly "data-placeholder"?: string
} => ({
    className: "starci-step-frame",
    ...(status === undefined ? {} : { "data-tone": stepStateTone(status.state), "data-state": status.state }),
    ...(flash === true ? { "data-flash": "true" } : {}),
    ...(facts?.isSelected === true ? { "data-selected": "true" } : {}),
    ...(facts?.isDimmed === true ? { "data-dimmed": "true" } : {}),
    ...(facts?.isPlaceholder === true ? { "data-placeholder": "true" } : {}),
})

/**
 * The facts of a card's frame beyond the run's state (A21, item 4), each read from the app's data, never a look:
 * - `isSelected` the step the reader or the camera picked: the frame's line turns the accent and doubles with a ring outside it;
 * - `isDimmed` a step outside what the reader is looking at (another path, a filter): the whole frame fades to the faded opacity;
 * - `isPlaceholder` a step not set up yet (dropped in, nothing chosen): the frame's line is dashed in the neutral border.
 */
export interface StepCardFrameFacts {
    readonly isSelected?: boolean
    readonly isDimmed?: boolean
    readonly isPlaceholder?: boolean
}

/** The core status mark of a parallel branch's own state. */
const ROW_MARK = { done: "done", running: "running", error: "error" } as const

/**
 * One way out: its words (cut with an ellipsis, the full words its tooltip), a parallel branch's state, and on the right edge at the row's middle its port:
 * a hollow dot in the one line colour (green once the run took the row) centred on the border (the dot the row's wire starts from), holding the app's handle.
 */
const row = (item: StepCardRow, index: number, renderPort: StepCardProps["renderPort"]): ReactElement => {
    const mark = item.state === "done" || item.state === "running" || item.state === "error" ? ROW_MARK[item.state] : undefined
    return h(
        "span",
        { key: item.id, className: "starci-step-card-row", "data-tone": item.tone, "data-state": item.state, "data-row": item.id, title: item.label },
        h("span", { className: "starci-step-card-row-label" }, h(Text, { role: "caption", overflow: "truncate" }, item.label)),
        mark === undefined ? null : h("span", { className: "starci-step-card-row-state" }, h(InlineStatus, { state: mark, label: item.stateLabel ?? "" })),
        h("span", { className: "starci-step-card-row-port" }, h("span", { className: "starci-step-card-row-dot", "aria-hidden": true }), renderPort === undefined ? null : renderPort(item, index)),
    )
}

/**
 * The triggers pill on the bottom edge: the bolt and the app's words for the count. When `onPress` is omitted,
 * renders a core `Badge` inside `EdgeSlotContext` (so `Badge` owns its surface mask and hairline border); when
 * `onPress` is given, renders a button that opens the app's drawer without pressing the card or dragging the canvas.
 */
export const triggersPill = (count: number, words: string, onPress: (() => void) | undefined): ReactElement => {
    const glyph = h("span", { key: "glyph", className: "starci-step-triggers-glyph", "aria-hidden": true }, h(Icon, { source: TRIGGER_KIND_ICONS.event, usage: "text" }))
    if (onPress === undefined) {
        return h(
            "span",
            { className: "starci-step-triggers starci-step-triggers-badge nodrag nopan", "data-count": count, title: words },
            h(EdgeSlotContext.Provider, { value: true }, h(Badge, { tone: "muted", startContent: glyph }, words)),
        )
    }
    return h(
        "button",
        {
            className: "starci-step-triggers starci-type-caption nodrag nopan",
            "data-count": count,
            title: words,
            type: "button",
            onClick: (event: { stopPropagation: () => void }) => {
                event.stopPropagation()
                onPress()
            },
            onPointerDown: (event: { stopPropagation: () => void }) => event.stopPropagation(),
        },
        glyph,
        h("span", { key: "words", className: "starci-step-triggers-words" }, words),
    )
}

/**
 * The card of one step of a workflow graph (the owner's node design and canvas, 2026-11-27): 196 wide (`STEP_CARD`), the start node too, and as tall as
 * its words (`stepCardHeight`, never under 96). Its head is the step's glyph (`STEP_CARD_GLYPHS`) on a neutral tile (`STEP_CARD_KIND_TONE`), or on the
 * soft pair of the run's state when `activity` is given (still: on a running step only the status chip's glyph turns), beside a small muted kind line
 * (`kindLabel`) over the name in the medium weight, up to two lines, and in the same column the description (`subtitle`, 12/17, muted, up to two
 * lines); the mode badge on a footer row of its own, 8px under, right-aligned (a control step's too, under its rows) (`ask` amber, `studio` purple, `manual` grey; `auto` none). Words beyond
 * two lines end in an ellipsis. The ONE badge slot is centred on the top border: the status pill in a run (`status`), the edit tag in the editor (`tags`);
 * a step automatic triggers point at carries its triggers pill centred on the bottom border (`triggers`).
 *
 * - **A control step** (`branch`, `loop`, `parallel`) keeps a 56px head (its name and the subtitle that says its kind and count of ways, one line each)
 *   and lists its ways out under it, one row each with an 8px by 12px padding and a 0.5px seam above every row (the first too); each row's port is a
 *   hollow dot in its tone on the right edge at the row's middle (`renderPort` puts the app's handle in it). During a run or a replay the row the run
 *   took lights up and the others dim (`StepCardRow.state`), and a parallel branch shows its own done or error mark.
 *
 * It is the card's inside only: the canvas that holds it gives the frame its size (`STEP_CARD.width` by `stepCardHeight(rows, props)`, border
 * included; the layout box `stepCardBox`, the ports `stepCardPorts`), draws the border, the selection and the handles; the card fills that frame and
 * seats its status and triggers pills on its edges. Import `@starci/grammar/core/ext/graph.css` once.
 */
/** The footer row's actions: ghost icon buttons whose press stays theirs (never the card's, never a canvas drag). */
const actionsOf = (actions: readonly StepCardAction[]): ReactElement =>
    h(
        "span",
        {
            className: "starci-step-card-actions nodrag nopan",
            onPointerDown: (event: { stopPropagation: () => void }) => event.stopPropagation(),
            onClick: (event: { stopPropagation: () => void }) => event.stopPropagation(),
        },
        actions.map((action) =>
            h(IconButton, { key: action.id, source: action.source, label: action.label, variant: "link", size: "sm", onPress: action.onPress, ...(action.isDisabled === true ? { isDisabled: true } : {}) }),
        ),
    )

export const StepCard = (props: StepCardProps): ReactElement => {
    const { kind, activity, kindLabel, title, subtitle, icon, mode, modeLabels, rows = [], renderPort, triggers, triggerLabel, onTriggersPress, actions = [] } = props
    const pill = triggers !== undefined && triggerLabel !== undefined && hasTriggersPill(props) ? triggerLabel(triggers) : undefined
    const source = icon ?? STEP_CARD_GLYPHS[kind]
    const badge = mode === undefined || mode === "auto" || modeLabels === undefined ? undefined : modeLabels[mode]
    const control = rows.length > 0
    const hasSub = subtitle !== undefined && subtitle !== ""
    return h(
        "span",
        {
            className: "starci-step-card",
            "data-kind": kind,
            "data-activity": activity,
            "data-rows": control ? String(rows.length) : undefined,
            "data-mode": badge === undefined ? undefined : mode,
            "data-status": hasTopChip(props) ? "true" : undefined,
            "data-triggers": pill === undefined ? undefined : "true",
        },
        topSlot(props),
        h(
            "span",
            { className: "starci-step-card-head" },
            // Colour is the run's state only: the activity's soft pair while a run is at the step, else the neutral tile every kind shares. The tile never
            // turns: a running step's one motion is its status pill's glyph (identity-mark "One motion per running thing").
            activity === undefined ? h(IconTile, { source, tone: STEP_CARD_KIND_TONE[kind] }) : h(IconTile, { source, activity }),
            h(
                "span",
                { className: "starci-step-card-text", title },
                !control && kindLabel !== undefined && kindLabel !== "" ? h("span", { className: "starci-step-card-kind starci-type-caption" }, kindLabel) : null,
                h(Text, { role: "label.item", overflow: control ? "truncate" : "clamp-2" }, title),
                control && hasSub ? h(Text, { role: "label.field", overflow: "truncate" }, subtitle) : null,
                // The description stands in the name's column, beside the tile, never under it (owner 2026-12-02, final).
                !control && hasSub ? h("span", { className: "starci-step-card-line", title: subtitle }, h(Text, { role: "caption", tone: "muted", overflow: "clamp-2" }, subtitle)) : null,
            ),
        ),
        control ? h("span", { className: "starci-step-card-rows" }, rows.map((item, index) => row(item, index, renderPort))) : null,
        // The mode badge stands in the body's footer row, on a plain card and a control step alike, never on the border or in a corner (rule 3).
        actions.length === 0 && (badge === undefined || mode === undefined || mode === "auto")
            ? null
            : h(
                  "span",
                  { className: "starci-step-card-foot", "data-actions": actions.length === 0 ? undefined : "true" },
                  actions.length === 0 ? null : actionsOf(actions),
                  badge === undefined || mode === undefined || mode === "auto" ? null : modeChip(mode, badge),
              ),
        triggers === undefined || pill === undefined ? null : triggersPill(triggers, pill, onTriggersPress),
    )
}
