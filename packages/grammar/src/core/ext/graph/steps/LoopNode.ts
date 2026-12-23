"use client"

import { createElement as h, type ReactElement, type ReactNode } from "react"
import { Icon, IconTile, Text, type IconSource } from "../../../index.js"
import { glyphSource } from "../../../leaf/Icon/glyphs.js"
import type { LayoutPort } from "../layout.js"
import { HeroCheck } from "../../../leaf/Icon/heroicons.js"
import { type StepCardActivity } from "../StepCard.js"
import { hasTopChip, type StepEditTag, type StepEditTagLabels } from "./slots.js"
import { modeBadge, topSlot, waitingLine, type StepRunStatus, type StepSetupSlots } from "./state.js"
import { hasModeBadge, stepStateTone } from "./stateRules.js"
import { triggersSlot, type StepTriggerSlots } from "./triggers.js"
import { triggersWords } from "./triggersWords.js"
import { LOOP_GLYPHS, LOOP_NODE, loopNodeFrame, loopNodePorts } from "./loopNodeSize.js"

/**
 * The two loops of a workflow: `forEach` runs one round per item of a list it knows (its total known: "3/5"), `until` runs a round, checks its condition
 * after it and stops when the condition holds or its limit runs out (its total unknown: "Lần 3 · tối đa 5").
 */
export type LoopVariant = "forEach" | "until"

/**
 * A way out of a loop, drawn as a pill on the node's edge: `next` (the loop is done: every item ran, or the condition held) leaves the bottom-mid and goes
 * on down the main road; `exhausted` (an `until` only: its limit ran out with the condition still false) leaves the right-mid, in the warning tone. In a
 * run the way the run took is `taken` (a check before its words).
 */
export interface LoopExit {
    readonly id: "next" | "exhausted"
    readonly label: string
    readonly taken?: boolean
}

/** What a loop node's box depends on: its triggers pill and its mode badge. */
export type LoopNodeText = StepTriggerSlots & Pick<StepSetupSlots, "mode" | "modeLabels">

export interface LoopNodeProps extends StepSetupSlots, StepTriggerSlots {
    /** The loop step's id, given back by `onLoopOpen`. */
    readonly stepId: string
    readonly variant: LoopVariant
    /** The loop's name ("Báo giá từng dịch vụ"): up to two lines, then cut with an ellipsis. */
    readonly title: string
    /**
     * One condition line, the app's words: a `forEach` says what it runs over and how many ("Mỗi dịch vụ khách hỏi · 5 dịch vụ"), an `until` its condition
     * and its spacing ("Tới khi khách cọc · mỗi 1 ngày").
     */
    readonly line: string
    /** The loop's glyph over the variant's (`LOOP_GLYPHS`). */
    readonly icon?: IconSource
    /** Where the run is at the loop: the round 40 tile takes the state's soft pair (`IconTile activity`); left out, neutral. */
    readonly activity?: StepCardActivity
    /**
     * The run view: the chip on the top edge ("3/5 · Đang đợi", "Lần 3 · tối đa 5", "Xong 4/5 · 1 vòng lỗi", "0 vòng") and the outline in its
     * state's tone. Left out, the setup view: a neutral outline and no chip.
     */
    readonly status?: StepRunStatus
    /** The editor's edit tags: ONE shown, by priority `problem`, `changed`, `new`, in the same centred top slot as `status` (rule 7; `status` wins). */
    readonly tags?: readonly StepEditTag[]
    /** The words of the edit tags, the app's. Required to draw a tag. */
    readonly tagLabels?: StepEditTagLabels
    /** The loop's ways out as pills on its edges (`next` bottom, `exhausted` right); left out, none are drawn. */
    readonly exits?: readonly LoopExit[]
    /** The round the run is at (or stopped at), given back by `onLoopOpen` so the app opens the body on it. */
    readonly round?: number
    /** The words of the open mark for assistive technology ("Mở các bước trong vòng lặp"). */
    readonly openLabel: string
    /**
     * Fires when the node is pressed (click, or Enter or Space on its open mark) with the step's id and `round`: the app opens the loop's body as a
     * subgraph in place on the canvas (the Grammar draws no popup and no body inside the node).
     */
    readonly onLoopOpen?: (stepId: string, round?: number) => void
    readonly dimmed?: boolean
    readonly isSelected?: boolean
    /** The app's handle at a port (an xyflow `Handle` with the port's id). */
    readonly renderPort?: (port: LayoutPort) => ReactNode
    /** The canvas's flash (`STEP_FLASH_MS`): a jump landed here, so the outline pulses once in the accent to show the reader where. */
    readonly isFlashing?: boolean
}

/**
 * A loop of a step graph as ONE compact node (owner 2026-12-02: "không cần giải thích từng bước"): the round 40 tile with the loop's glyph on the state's
 * plate, the name, one condition line and a chevron that says it opens; in a run the state chip on the top edge. No body rows, no round dots and no back
 * edge: the body is drawn only in the subgraph the app opens on `onLoopOpen`, with the same shapes (a loop inside it is again one compact node), and the
 * rounds in a `RoundStrip` above that subgraph. Leaving the loop goes on down the main road (`next`), or out of its right side when an `until` runs out
 * (`exhausted`).
 */
export const LoopNode = (props: LoopNodeProps): ReactElement => {
    const { stepId, variant, title, line, icon, activity, status, exits = [], round, openLabel, onLoopOpen, dimmed, isSelected, isFlashing, renderPort } = props
    const source = icon ?? LOOP_GLYPHS[variant]
    const open = (): void => onLoopOpen?.(stepId, round)
    return h(
        "span",
        {
            className: "starci-loop-node",
            "data-variant": variant,
            "data-tone": status === undefined ? undefined : stepStateTone(status.state),
            "data-state": status?.state,
            "data-dimmed": dimmed === true ? "true" : undefined,
            "data-selected": isSelected === true ? "true" : undefined,
            "data-flash": isFlashing === true ? "true" : undefined,
            "data-triggers": triggersWords(props) === undefined ? undefined : "true",
            "data-status": hasTopChip(props) ? "true" : undefined,
            style: { inlineSize: LOOP_NODE.width, blockSize: loopNodeFrame(props) },
            title,
            onClick: onLoopOpen === undefined ? undefined : open,
        },
        topSlot(props),
        h(
            "span",
            { className: "starci-loop-node-head" },
            activity === undefined ? h(IconTile, { source, tone: "neutral" }) : h(IconTile, { source, activity }),
            h(
                "span",
                { className: "starci-loop-node-text" },
                h(Text, { role: "label.item", overflow: "clamp-2" }, title),
                h(Text, { role: "label.field", overflow: "truncate" }, line),
                waitingLine(props),
            ),
            // The open mark is a real button, so the keyboard reaches it; its press bubbles to the node's one handler.
            h("button", { type: "button", className: "starci-loop-node-open", "aria-label": openLabel }, h(Icon, { source: glyphSource("chevron-end"), usage: "text" })),
        ),
        // The mode badge is the body's footer row, under the head, never on the border (rule 3).
        hasModeBadge(props) ? h("span", { className: "starci-step-card-foot starci-loop-node-foot" }, modeBadge(props)) : null,
        triggersSlot(props),
        exits.map((exit) =>
            h(
                "span",
                { key: exit.id, className: "starci-loop-node-exit starci-type-caption", "data-exit": exit.id, "data-taken": exit.taken === true ? "true" : undefined },
                exit.taken === true ? h("span", { className: "starci-loop-node-exit-check", "aria-hidden": true }, h(Icon, { source: HeroCheck, usage: "text" })) : null,
                exit.label,
            ),
        ),
        renderPort === undefined ? null : loopNodePorts(variant, props).map((port) => h("span", { key: port.id, className: "starci-step-shape-port", style: { insetInlineStart: port.at?.x, insetBlockStart: port.at?.y } }, renderPort(port))),
    )
}
