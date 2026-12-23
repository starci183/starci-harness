"use client"

import { createElement as h, type ReactElement, type ReactNode } from "react"
import { Icon, IconButton, IconTile, InlineStatus, Text, type IconSource, type TileActivity } from "../../index.js"
import { EdgeSlotContext } from "../../edgeSlotContext.js"
import { Badge } from "../../leaf/Badge/index.js"
import { hasTriggersPill } from "./stepCardSize.js"
import { TRIGGER_KIND_ICONS } from "./steps/triggerIcons.js"
import { hasTopChip, type StepEditTag, type StepEditTagLabels } from "./steps/slots.js"
import { modeChip, topSlot, type StepRunStatus } from "./steps/state.js"
import { STEP_CARD_GLYPHS, STEP_CARD_KIND_TONE, type STEP_CARD_KINDS, type STEP_CARD_ROW_TONES } from "./stepCardLook.js"
export type StepCardKind = (typeof STEP_CARD_KINDS)[number]

/**
 * How a step runs, the owner's four modes. `auto` draws no badge (the default needs no word); `ask` ("ask first") is amber, `studio` (a person works it in
 * the studio) purple, `manual` (the person does it by hand) grey. The words are the app's (`modeLabels`).
 */
export type StepCardMode = "auto" | "ask" | "studio" | "manual"

/** The words of the three modes that carry a badge, in the app's language. */
export type StepCardModeLabels = Readonly<Record<Exclude<StepCardMode, "auto">, string>>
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
