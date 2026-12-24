import type { LayoutPort } from "../layout.js"
import { hasModeBadge } from "./stateRules.js"
import { STEP_CARD, STEP_PILL } from "../stepCardSize.js"
import { triggersWords } from "./triggersWords.js"
import type { IconSource } from "../../../index.js"
import { STEP_CARD_GLYPHS } from "../stepCardLook.js"
import { HeroListCheck } from "../../../leaf/Icon/heroicons.js"
import type { LoopVariant, LoopNodeText } from "./LoopNode.js"

// The size, ports and glyphs of a loop node: plain values, which a server component can read too.

/** The glyph of each loop when the app gives none: a list with checks for `forEach`, the repeat arrows for `until`. */
export const LOOP_GLYPHS: Readonly<Record<LoopVariant, IconSource>> = {
    forEach: HeroListCheck,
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
