"use client"

import { createElement as h, type ReactElement, type ReactNode } from "react"
import { IconButton, InlineStatus, Text, type IconSource, type TileActivity } from "../../index.js"
import type { StepGiven } from "./steps/given.js"
import type { StepEditTag, StepEditTagLabels } from "./steps/slots.js"
import { topSlot, type StepRunStatus, type StepSetupSlots } from "./steps/state.js"
import { stepRow } from "./steps/stepRow.js"
import type { StepTriggerSlots } from "./steps/triggers.js"
import { STEP_CARD_GLYPHS, type STEP_CARD_KINDS, type STEP_CARD_ROW_TONES } from "./stepCardLook.js"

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

/** One way out of a control step: its words (the condition, "else · Send a reminder"), its tone and, in a run, its state. */
export interface StepCardRow {
    readonly id: string
    readonly label: string
    readonly tone: StepCardRowTone
    readonly state?: StepCardRowState
    /** The word of `done`, `running` or `error` (the app's: "Done", "Error"), read after the label. */
    readonly stateLabel?: string
}

/**
 * Where a run is at a step: the run states of the subject tile (`TileActivity`, looks in `TILE_ACTIVITY_LOOK`): `running` the info soft pair, still (the
 * status chip's glyph is the one that turns), `needsYou` warning (still), `ask` pink, `pending`, `expired` (dimmed), `stopped` and `idle` neutral, `done` success, `error` danger.
 */
export type StepCardActivity = TileActivity

/**
 * One command of a step card in the editor ("Edit", "Delete"): a ghost icon button at the card's foot. Its press never presses the card or drags the
 * canvas. The words are the app's and become the button's accessible name.
 */
export interface StepCardAction {
    readonly id: string
    readonly label: string
    readonly source: IconSource
    readonly onPress: () => void
    readonly isDisabled?: boolean
}

export interface StepCardProps extends StepSetupSlots, StepTriggerSlots, StepGiven {
    readonly kind: StepCardKind
    /**
     * Where the run is at this step (colour is run STATE only). Given, the card's tile takes the state's soft pair
     * (`IconTile activity`; a running tile is still); left out (a definition graph, or a step the run has not reached), the tile is neutral like every other card's.
     */
    readonly activity?: StepCardActivity
    /**
     * The width the layout gave the card (`layoutSteps` picks it: wide on a straight run, narrow in a branch). The words wrap at it, so the frame and the
     * card agree. Left out, a straight run's (`STEP_CARD.width`).
     */
    readonly width?: number
    /** The words stand under the tile and what is at the row's end, because those of a step beside it do (`StepsLaid.stacked`); left out, only when they have no room there. */
    readonly isStacked?: boolean
    /** The step's name, up to two lines, then cut with an ellipsis (the full name is its tooltip). A control step's name is one line. */
    readonly title: string
    /** One muted line under the name: what the step does, or a control step's kind and count of ways ("If · 2 ways"). */
    readonly subtitle?: string
    /** The run's state at this step, on the card's top edge: the state's glyph and the app's words ("Done · 12s") in the state's soft pair. */
    readonly status?: StepRunStatus
    /**
     * The editor's edit tags of the step (`problem` "Problem", `changed` "Changed", `new` "New"): the card shows ONE, by that priority, in the same centred
     * top slot as the run status (rule 7: the top slot is the node's only badge slot; no badge sits in a corner). `status` wins.
     */
    readonly tags?: readonly StepEditTag[]
    /** The words of the edit tags, the app's. Required to draw a tag. */
    readonly tagLabels?: StepEditTagLabels
    /** The step's own glyph, over the kind's (a node's package icon). */
    readonly icon?: IconSource
    /** The ways out of a control step (`branch`, `loop`, `parallel`), one row each, in order; the last row of a branch is its "else". */
    readonly rows?: readonly StepCardRow[]
    /**
     * The output port of a row: the app's handle (an xyflow `Handle` with the row's id), drawn on the card's right edge at the row's middle, so each row's
     * edge leaves from its own row. The card itself draws no handle: the canvas that holds it owns them.
     */
    readonly renderPort?: (row: StepCardRow, index: number) => ReactNode
    /**
     * The step's own commands, ghost icon buttons on a row of their own at the card's foot (`stepCardHeight` counts it). Left out or empty, the card
     * draws none.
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

/** The card's commands: ghost icon buttons whose press stays theirs (never the card's, never a canvas drag). */
const actionsOf = (actions: readonly StepCardAction[]): ReactElement =>
    h(
        "span",
        {
            className: "starci-step-card-actions nodrag nopan",
            onPointerDown: (event: { stopPropagation: () => void }) => event.stopPropagation(),
            onClick: (event: { stopPropagation: () => void }) => event.stopPropagation(),
        },
        actions.map((action) =>
            h(IconButton, { key: action.id, source: action.source, label: action.label, variant: "link", onPress: action.onPress, ...(action.isDisabled === true ? { isDisabled: true } : {}) }),
        ),
    )

/**
 * Use when one step of a workflow graph acts, asks, writes or decides by rows; not for an if, a switch, a parallel, a wait or an end: `StepShape`; a loop: `LoopNode`.
 *
 * The step in one row: its tile (the provider's logo it acts on, else its glyph), its name over one muted line, and at the end its short state, how it runs,
 * its triggers and the people it is given to. The run's state, or the editor's tag, sits on the top edge. A control step (`rows`) lists its ways out
 * under the row, each with its port on the right edge.
 *
 * It is the card's inside only: the canvas gives the frame its size (`stepCardBox`), its line and its state (`stepCardFrame`). Import
 * `@starci/grammar/core/ext/graph.css` once.
 */
export const StepCard = (props: StepCardProps): ReactElement => {
    const { kind, activity, icon, rows = [], renderPort, actions = [] } = props
    return h(
        "span",
        { className: "starci-step-card", "data-kind": kind, "data-activity": activity, "data-rows": rows.length > 0 ? String(rows.length) : undefined },
        topSlot(props),
        stepRow(props, icon ?? STEP_CARD_GLYPHS[kind]),
        rows.length > 0 ? h("span", { className: "starci-step-card-rows" }, rows.map((item, index) => row(item, index, renderPort))) : null,
        actions.length === 0 ? null : actionsOf(actions),
    )
}
