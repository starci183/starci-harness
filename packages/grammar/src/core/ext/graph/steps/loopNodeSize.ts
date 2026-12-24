import type { LayoutPort } from "../layout.js"
import { hasModeBadge } from "./stateRules.js"
import { STEP_CARD, STEP_PILL } from "../stepCardSize.js"
import { triggersWords } from "./triggersWords.js"
import type { IconSource } from "../../../index.js"
import { STEP_CARD_GLYPHS } from "../stepCardLook.js"
import { createElement as h } from "react"
import type { LoopVariant, LoopNodeText } from "./LoopNode.js"

// The size, ports and glyphs of a loop node: plain values, which a server component can read too.

/** A Heroicons-24-outline-style glyph: one or more paths, stroke 1.5, round ends. */
const glyph =
    (...paths: readonly string[]): IconSource =>
    (props) =>
        h(
            "svg",
            { ...props, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" },
            ...paths.map((d, index) => h("path", { key: index, d })),
        )

/** The glyph of each loop when the app gives none: a list with checks for `forEach`, the repeat arrows for `until`. */
export const LOOP_GLYPHS: Readonly<Record<LoopVariant, IconSource>> = {
    forEach: glyph("M10.5 6.75h9.75M10.5 12h9.75m-9.75 5.25h9.75", "m3.75 6.75 1.5 1.5 2.25-2.25", "m3.75 12 1.5 1.5 2.25-2.25", "m3.75 17.25 1.5 1.5 2.25-2.25"),
    until: STEP_CARD_GLYPHS.loop,
}

/** The box of a loop node: a step card's (196 by 96), the canvas lays it out at this size. */
export const LOOP_NODE = { width: STEP_CARD.width, height: STEP_CARD.height } as const

/** The footer row a loop node's mode badge stands on, inside its frame under the head (rule 3): 8px over its 16 line and 8 under it. */
export const LOOP_NODE_FOOT = 24

/** The frame height of a loop node: `LOOP_NODE.height`, and its mode badge's footer row (`LOOP_NODE_FOOT`) when it has one. */
export const loopNodeFrame = (text?: LoopNodeText): number => LOOP_NODE.height + (text !== undefined && hasModeBadge(text) ? LOOP_NODE_FOOT : 0)

/**
 * The layout box of a loop node: its frame (`loopNodeFrame`) and, under a triggers pill, the pill's half that stands below the frame (`STEP_PILL.below`),
 * so the `next` wire starts at the pill's bottom. Pass the node's props (`triggers`, `triggerLabel`, `mode`, `modeLabels`); left out, the frame.
 */
export const loopNodeBox = (text?: LoopNodeText): { readonly width: number; readonly height: number } => ({
    width: LOOP_NODE.width,
    height: loopNodeFrame(text) + (triggersWords(text) === undefined ? 0 : STEP_PILL.below),
})

/**
 * The ports of a loop node: `in` at its top-mid, `next` at the bottom-mid of its box (below a triggers pill), and `exhausted` at its right-mid of the
 * frame for an `until`.
 */
export const loopNodePorts = (variant: LoopVariant, text?: LoopNodeText): readonly LayoutPort[] => {
    const { width, height } = loopNodeBox(text)
    const ports: LayoutPort[] = [{ id: "in", side: "NORTH", at: { x: width / 2, y: 0 } }, { id: "next", side: "SOUTH", at: { x: width / 2, y: height } }]
    if (variant === "until") ports.push({ id: "exhausted", side: "EAST", at: { x: width, y: loopNodeFrame(text) / 2 } })
    return ports
}
