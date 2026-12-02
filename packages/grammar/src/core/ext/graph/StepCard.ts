"use client"

import { createElement as h, type ReactElement, type ReactNode } from "react"
import { Icon, IconTile, InlineStatus, Text, type IconSource, type TileActivity } from "../../index.js"
import type { IconTileTone } from "../../leaf/IconTile/index.js"
import { returnsMark } from "./steps/glyphs.js"

/**
 * What a step of a workflow is, which picks the glyph of its tile (`STEP_CARD_KINDS`; the tile itself is neutral, the owner's one colour, 2026-12-01):
 * - `trigger` starts the run; `action` does a step; `ai` asks a model; `wait` waits for an event or a time; `approval` waits for a person;
 *   `code` runs the workspace's own code; `end` closes a path.
 * - The control steps draw their ways out as rows (`rows`): `branch` (an if with exactly two rows, or a switch with three or more, the last one the
 *   "else"), `loop` (three rows: the body, the stop condition, the limit) and `parallel` (one row per branch that runs at the same time); `join` is the
 *   step the branches of a parallel meet at.
 */
export const STEP_CARD_KINDS = ["trigger", "action", "ai", "wait", "branch", "approval", "code", "end", "loop", "parallel", "join"] as const
export type StepCardKind = (typeof STEP_CARD_KINDS)[number]

/**
 * How a step runs, the owner's four modes. `auto` draws no badge (the default needs no word); `ask` ("ask first") is amber, `studio` (a person works it in
 * the studio) purple, `manual` (the person does it by hand) grey. The words are the app's (`modeLabels`).
 */
export type StepCardMode = "auto" | "ask" | "studio" | "manual"

/** The words of the three modes that carry a badge, in the app's language. */
export type StepCardModeLabels = Readonly<Record<Exclude<StepCardMode, "auto">, string>>

/**
 * What a row's way out means, which says whether the edge that leaves its port is solid or dashed (`STEP_CARD_EDGE`). Every tone draws in the ONE line
 * colour (owner 2026-12-01, "chốt 1 màu thôi"): the main road is solid, every other road is dashed, and colour is left to the run's state.
 * - `main` the main road (solid); `warning` a road that needs care; `else` the road when nothing else matches, a timeout or the limit of a loop;
 * - `back` a loop's body, whose last step returns to the loop; `stop` a loop's stop condition;
 * - `branch` one branch of a parallel step (every tone but `main` dashed).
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

/** One way a workflow starts, listed on its `trigger` card: its words (whole, wrapping, never cut) and its own glyph. */
export interface StepCardTrigger {
    readonly id: string
    readonly label: string
    readonly icon?: IconSource
    /** A soft neutral chip on the row's right (owner 2026-12-01: the manual row's "Mặc định"). */
    readonly tag?: string
}

/** The start card's add row (owner 2026-12-01): the last row of its triggers, a dashed round tile with a plus and the words in the secondary ink; the whole row presses. */
export interface StepCardAdd {
    readonly label: string
    readonly onPress: () => void
}

/**
 * Where a run is at a step: the run states of the subject tile (`TileActivity`, looks in `TILE_ACTIVITY_LOOK`): `running` the info soft pair, still (the
 * status chip's glyph is the one that turns), `needsYou` warning (pulsing), `ask` pink, `pending`, `expired` (dimmed), `stopped` and `idle` neutral, `done` success, `error` danger.
 */
export type StepCardActivity = TileActivity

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
     * (its head is fixed). The card's height follows the lines it really takes: size its frame with `stepCardHeight(rows, triggers, props)`.
     */
    readonly title: string
    /**
     * What the step does, under the head in the secondary ink at the caption size ("VietQR · 40% giá · mã lịch"): up to two lines, then cut with an
     * ellipsis. For a control step it sits under the name in the head, one line, and says its kind and count of ways ("Nếu · 2 đường").
     */
    readonly subtitle?: string
    /** The ways a `trigger` card starts the workflow, one per line under its name, whole and never cut (the owner's start node). */
    readonly triggers?: readonly StepCardTrigger[]
    /** `trigger` only: the add row under the triggers (owners and managers); left out, none. Its press is its own: it never presses the card. */
    readonly addTrigger?: StepCardAdd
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
     * How many ways come back to this step from later ones, in the app's words ("2 lối quay về"; owner 2026-12-02, decision 4): a small marker with the
     * return glyph on the top edge at its end, where a jump pill (`StepJump`) lands. Left out or empty, none.
     */
    readonly returns?: string
}

/**
 * The geometry of the card, in graph units (px at zoom 1), for the canvas's layout (the owner's canvas, 2026-11-27: 196 by 96; the room between cards
 * is `LAYERED_STEP_SPACING`'s): every card is `width` wide, the start node too, and never under `height`; a control step is its 56px head (`head`) plus
 * one `row` per way out, each row the 8px block padding, a 16px line and its 0.5px seam (a switch of three is 152 tall).
 */
export const STEP_CARD = { width: 196, height: 96, head: 56, row: 32 } as const

/**
 * The text a card's height depends on (`StepCardProps`' own fields, so a canvas passes the props it draws the card with): the kind line, the name (up to
 * two lines), the description (`subtitle`, up to two lines) and the mode badge, which stands on a line of its own under the description.
 */
export type StepCardText = Pick<StepCardProps, "title" | "subtitle" | "kindLabel" | "mode" | "modeLabels">

/** The lines a plain card draws: its kind line (0 or 1), its name (1 or 2), its description (0 to 2) and whether its mode badge takes a line. */
export interface StepCardLines {
    readonly kind: 0 | 1
    readonly title: 1 | 2
    readonly description: 0 | 1 | 2
    readonly badge: boolean
}

/**
 * The type the card's words are set in, read by the measure (`src/common/ramps.css`): the name in `label.item` (14/20, medium), the kind line and the
 * description in `caption` (12/16), and the room each has across: the name beside the 40 tile (196 less the 12px insets, the tile, the 8px gap and the
 * 1px border each side), the description the card's width less its insets and border.
 */
const STEP_CARD_TYPE = {
    title: { size: 14, weight: 500, line: 20, across: 122 },
    description: { size: 12, weight: 400, line: 16, across: 170 },
    kind: { line: 16 },
    badge: { line: 16 },
    gap: 4,
    inset: 8,
} as const

/** The width of a run of words in px: the page's own font through a canvas, or about 0.55em a character where there is no canvas (a server, jsdom). */
type TextWidth = (text: string, size: number, weight: number) => number

let stepCanvas: CanvasRenderingContext2D | null | undefined
const stepTextWidth: TextWidth = (text, size, weight) => {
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
const linesOf = (text: string, across: number, size: number, weight: number, most: number, width: TextWidth): number => {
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

/** The head of a card: the 40 tile beside its kind line over its name, 8px above and below, never under `STEP_CARD.head`. */
const headHeight = (lines: StepCardLines | undefined): number =>
    lines === undefined ? STEP_CARD.head : Math.max(STEP_CARD.head, 2 * STEP_CARD_TYPE.inset + lines.kind * STEP_CARD_TYPE.kind.line + lines.title * STEP_CARD_TYPE.title.line)

/**
 * The height a card draws at, never less than 96 (`STEP_CARD.height`):
 * - a plain card: its head (the 40 tile beside the kind line and the name's one or two lines), then its description's lines and its mode badge's line,
 *   each after a 4px gap, then 8px;
 * - a control step: its 56px head plus one 32px row per way out;
 * - the start card: its head plus its trigger rows (the add row counted) and 8px.
 * Pass the card's `text` (its props) so the name's and the description's real line count is measured; left out, the name and the description are
 * taken as one line each (96 tall).
 */
export const stepCardHeight = (rows: number, triggers = 0, text?: StepCardText): number => {
    const lines = text === undefined ? undefined : stepCardLines(text)
    if (rows > 0) return Math.max(STEP_CARD.height, STEP_CARD.head + rows * STEP_CARD.row)
    const head = headHeight(lines)
    if (triggers > 0) return Math.max(STEP_CARD.height, head + triggers * STEP_CARD.row + 8)
    if (lines === undefined) return STEP_CARD.height
    const { gap, description, badge } = STEP_CARD_TYPE
    const words = lines.description === 0 ? 0 : gap + lines.description * description.line
    const mode = lines.badge ? gap + badge.line : 0
    return Math.max(STEP_CARD.height, head + words + mode)
}

/**
 * The one line colour of a step graph's wire, the cards' own border colour (`--border`, owner 2026-12-01: "mấy cái đường nối cùng màu border nhé"), for a canvas that strokes its own edges. `StepWire` never sets it
 * inline: its stylesheet draws the same colour and turns a taken wire green, so the run's state always wins.
 */
export const STEP_CARD_LINE = "var(--border)"

/**
 * The look of the edge that leaves a row's port, for the canvas's edge: its stroke and whether it is dashed. ONE colour for every tone (owner 2026-12-01,
 * "chốt 1 màu thôi"): `STEP_CARD_LINE`, so a colour on a wire only ever says the run's state. The main road is solid; every other road (warning, else, a
 * loop's return and its stop, a parallel branch) is dashed (`STEP_CARD_DASH`), the two looks the wire legend (`WireLegend`) shows.
 */
export const STEP_CARD_EDGE: Readonly<Record<StepCardRowTone, { readonly stroke: string; readonly dashed: boolean }>> = {
    main: { stroke: STEP_CARD_LINE, dashed: false },
    warning: { stroke: STEP_CARD_LINE, dashed: true },
    else: { stroke: STEP_CARD_LINE, dashed: true },
    back: { stroke: STEP_CARD_LINE, dashed: true },
    stop: { stroke: STEP_CARD_LINE, dashed: true },
    branch: { stroke: STEP_CARD_LINE, dashed: true },
}

/** The stroke dashes of a dashed row edge (a `stroke-dasharray`). */
export const STEP_CARD_DASH = "6 4"

/**
 * The tile tone of each kind on a definition graph: neutral (the gray soft pair) for EVERY kind (owner 2026-12-01, "chốt 1 màu thôi"). A kind is told
 * by its glyph (`STEP_CARD_GLYPHS`) and its kind line, never by a colour; a colour on the tile only ever says where a run is (`StepCardProps.activity`).
 */
export const STEP_CARD_KIND_TONE: Readonly<Record<StepCardKind, IconTileTone>> = {
    trigger: "neutral",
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
    trigger: glyph("m3.75 13.5 10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75Z"),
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
 * One way to start on the start card (owner 2026-12-01, option A): an equal 32px row with the seam above it, its glyph on a small round neutral tile (24), its plain
 * words, and its tag (the manual row's "Mặc định") as a soft neutral chip on the right.
 */
const trigger = (item: StepCardTrigger): ReactElement =>
    h(
        "span",
        { key: item.id, className: "starci-step-card-trigger", title: item.label },
        h("span", { className: "starci-step-card-trigger-tile", "aria-hidden": true }, h(IconTile, { source: item.icon ?? STEP_CARD_GLYPHS.trigger, tone: "neutral", size: "item" })),
        h("span", { className: "starci-step-card-trigger-label" }, h(Text, { role: "caption", overflow: "truncate" }, item.label)),
        item.tag === undefined || item.tag === "" ? null : h("span", { className: "starci-step-card-trigger-tag starci-type-caption" }, item.tag),
    )

const PLUS: IconSource = glyph("M12 4.5v15m7.5-7.5h-15")

/** The add row: the same row, a dashed round tile with a plus and the words in the secondary ink; a button whose press stops at it. */
const addRow = (add: StepCardAdd): ReactElement =>
    h(
        "button",
        {
            key: "add",
            type: "button",
            className: "starci-step-card-trigger starci-step-card-trigger-add",
            onClick: (event: { stopPropagation: () => void }) => {
                event.stopPropagation()
                add.onPress()
            },
            onPointerDown: (event: { stopPropagation: () => void }) => event.stopPropagation(),
        },
        h("span", { className: "starci-step-card-trigger-tile starci-step-card-trigger-tile-add", "aria-hidden": true }, h(Icon, { source: PLUS, usage: "text" })),
        h("span", { className: "starci-step-card-trigger-label" }, h(Text, { role: "caption", overflow: "truncate" }, add.label)),
    )

/**
 * The card of one step of a workflow graph (the owner's node design and canvas, 2026-11-27): 196 wide (`STEP_CARD`), the start node too, and as tall as
 * its words (`stepCardHeight`, never under 96). Its head is the step's glyph (`STEP_CARD_GLYPHS`) on a neutral tile (`STEP_CARD_KIND_TONE`), or on the
 * soft pair of the run's state when `activity` is given (still: on a running step only the status chip's glyph turns), beside a small muted kind line
 * (`kindLabel`: "Hành động", "AI", "Chờ sự kiện") over the name in the medium weight, up to two lines; under the head the description (`subtitle`) in
 * the secondary ink at the caption size, up to two lines; the mode badge stands at the bottom-right corner on a line of its own (`ask` amber, `studio`
 * purple, `manual` grey; `auto` none). Words beyond two lines end in an ellipsis.
 *
 * - **The start node** (`trigger`) is a card like any other: no ring of its own (the canvas's selection ring is every card's), its bolt glyph on the
 *   neutral tile, and it lists every way the workflow starts under its name (`triggers`), one per line, whole and wrapping.
 * - **A control step** (`branch`, `loop`, `parallel`) keeps a 56px head (its name and the subtitle that says its kind and count of ways, one line each)
 *   and lists its ways out under it, one row each with an 8px by 12px padding and a 0.5px seam above every row (the first too); each row's port is a
 *   hollow dot in its tone on the right edge at the row's middle (`renderPort` puts the app's handle in it). During a run or a replay the row the run
 *   took lights up and the others dim (`StepCardRow.state`), and a parallel branch shows its own done or error mark.
 *
 * It is the card's inside only: the canvas that holds it gives the frame its size (`STEP_CARD.width` by `stepCardHeight(rows, triggers, props)`, border
 * included, and lays the graph out at that size), draws the border, the selection, the run status on the border and the handles; the card fills that
 * frame. Import `@starci/grammar/core/ext/graph.css` once.
 */
export const StepCard = (props: StepCardProps): ReactElement => {
    const { kind, activity, kindLabel, title, subtitle, triggers = [], addTrigger, icon, mode, modeLabels, rows = [], renderPort, returns } = props
    const source = icon ?? STEP_CARD_GLYPHS[kind]
    const badge = mode === undefined || mode === "auto" || modeLabels === undefined ? undefined : modeLabels[mode]
    const control = rows.length > 0
    const hasSub = subtitle !== undefined && subtitle !== ""
    return h(
        "span",
        { className: "starci-step-card", "data-kind": kind, "data-activity": activity, "data-rows": control ? String(rows.length) : undefined, "data-mode": badge === undefined ? undefined : mode, "data-returns": returns === undefined || returns === "" ? undefined : "true" },
        h(
            "span",
            { className: "starci-step-card-head" },
            // Colour is the run's state only: the activity's soft pair while a run is at the step, else the neutral tile every kind shares. The tile never
            // turns: a running step's one motion is its status chip's glyph (identity-mark "One motion per running thing").
            activity === undefined ? h(IconTile, { source, tone: STEP_CARD_KIND_TONE[kind] }) : h(IconTile, { source, activity }),
            h(
                "span",
                { className: "starci-step-card-text", title },
                !control && kindLabel !== undefined && kindLabel !== "" ? h("span", { className: "starci-step-card-kind starci-type-caption" }, kindLabel) : null,
                h(Text, { role: "label.item", overflow: control ? "truncate" : "clamp-2" }, title),
                control && hasSub ? h(Text, { role: "label.field", overflow: "truncate" }, subtitle) : null,
            ),
        ),
        triggers.length > 0 || addTrigger !== undefined ? h("span", { className: "starci-step-card-triggers" }, ...triggers.map(trigger), addTrigger === undefined ? null : addRow(addTrigger)) : null,
        !control && triggers.length === 0 && hasSub ? h("span", { className: "starci-step-card-line", title: subtitle }, h(Text, { role: "caption", overflow: "clamp-2" }, subtitle)) : null,
        control ? h("span", { className: "starci-step-card-rows" }, rows.map((item, index) => row(item, index, renderPort))) : null,
        badge === undefined ? null : h("span", { className: "starci-step-card-mode starci-type-caption", "data-mode": mode }, badge),
        returnsMark(returns),
    )
}
