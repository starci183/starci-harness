"use client"

import { createElement as h, type ReactElement, type ReactNode } from "react"
import type { IconSource } from "../../../index.js"
import type { LayoutPort } from "../layout.js"
import type { StepCardActivity } from "../StepCard.js"
import type { StepGiven } from "./given.js"
import { LOOP_GLYPHS, LOOP_NODE, loopNodeBox, loopNodePorts } from "./loopNodeSize.js"
import type { StepEditTag, StepEditTagLabels } from "./slots.js"
import { topSlot, type StepRunStatus, type StepSetupSlots } from "./state.js"
import { stepStateTone } from "./stateRules.js"
import { stepRow } from "./stepRow.js"
import type { StepTriggerSlots } from "./triggers.js"

/** The two loops of a workflow: `forEach` runs one round per item of a list it knows, `until` runs a round, checks its condition and stops when it holds or its tries run out. */
export type LoopVariant = "forEach" | "until"

/** What a loop node's box depends on (`LoopNodeProps`' own fields): the canvas passes the props it draws the node with. */
export type LoopNodeText = Pick<LoopNodeProps, "title" | "line" | "state" | "people" | "mode" | "modeLabels" | "triggers" | "triggerLabel" | "width" | "isStacked" | "status" | "tags">

export interface LoopNodeProps extends StepSetupSlots, StepTriggerSlots, StepGiven {
    /** The loop step's id, given back by `onLoopOpen`. */
    readonly stepId: string
    readonly variant: LoopVariant
    /** The width of the column the layout gave the step (`layoutSteps`); left out, a straight run's. */
    readonly width?: number
    /** The words stand under the tile and what is at the row's end, because those of a step beside it do (`StepsLaid.stacked`); left out, only when they have no room there. */
    readonly isStacked?: boolean
    /** The loop's name: up to two lines, then an ellipsis. */
    readonly title: string
    /** One muted line, the app's words: what a `forEach` runs over ("Each item of the list"), an `until`'s condition and spacing ("Until it is paid, every day"). */
    readonly line: string
    /** The loop's glyph over the variant's (`LOOP_GLYPHS`). */
    readonly icon?: IconSource
    /** Where the run is at the loop: the tile takes the state's soft pair; left out, neutral. */
    readonly activity?: StepCardActivity
    /** The run's state at the loop, on its top edge ("Round 3 of 5"), and the outline in its tone. Left out, a plain outline. */
    readonly status?: StepRunStatus
    /** The editor's edit tags: ONE shown, by priority `problem`, `changed`, `new`, in the same top slot as `status` (`status` wins). */
    readonly tags?: readonly StepEditTag[]
    /** The words of the edit tags, the app's. Required to draw a tag. */
    readonly tagLabels?: StepEditTagLabels
    /** The round the run is at (or stopped at), given back by `onLoopOpen` so the app opens the body on it. */
    readonly round?: number
    /** The words of the press for assistive technology ("Open the steps inside the loop"). */
    readonly openLabel: string
    /** Fires with the step's id and `round` when the node is pressed: the app opens the loop's body as a graph of its own. */
    readonly onLoopOpen?: (stepId: string, round?: number) => void
    readonly dimmed?: boolean
    readonly isSelected?: boolean
    /** The app's handle at a port (an xyflow `Handle` with the port's id). */
    readonly renderPort?: (port: LayoutPort) => ReactNode
    /** The canvas's flash (`STEP_FLASH_MS`): a jump landed here, so the outline pulses once in the accent to show the reader where. */
    readonly isFlashing?: boolean
}

/**
 * Use when a step of a workflow graph repeats steps of its own; not when it acts once: `StepCard`.
 *
 * The loop as one card with a second one behind it: its tile, its name over what it runs over, its short state ("3 steps") and the rest of a step's row. Pressing
 * it opens its body, which the app draws as a graph of its own; the words of its ways out stand on their roads.
 */
export const LoopNode = (props: LoopNodeProps): ReactElement => {
    const { stepId, variant, title, line, icon, status, round, openLabel, onLoopOpen, dimmed, isSelected, isFlashing, renderPort } = props
    const box = loopNodeBox(props)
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
            style: { inlineSize: box.width, blockSize: box.height },
            title,
        },
        h("span", { className: "starci-loop-node-behind", "aria-hidden": true }),
        h(
            "span",
            { className: "starci-loop-node-card" },
            // The press covers the card under what stands on it, so the people and the triggers keep their own.
            onLoopOpen === undefined ? null : h("button", { type: "button", className: "starci-loop-node-open", "aria-label": `${title}. ${openLabel}`, onClick: () => onLoopOpen(stepId, round) }),
            topSlot(props),
            stepRow({ ...props, subtitle: line, width: box.width - LOOP_NODE.behind }, icon ?? LOOP_GLYPHS[variant]),
        ),
        renderPort === undefined ? null : loopNodePorts(variant, props).map((port) => h("span", { key: port.id, className: "starci-step-shape-port", style: { insetInlineStart: port.at?.x, insetBlockStart: port.at?.y } }, renderPort(port))),
    )
}
