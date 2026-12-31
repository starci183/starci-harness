import type { LayoutPort } from "../layout.js"
import { STEP_CARD, hasEditTag, stepRowHeight, stepRowLines, stepRowWidth, type StepCardText, type StepRowBox } from "../stepCardSize.js"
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

/** A loop node: a card of a straight run, and how far the second outline behind it shows under and beside it (its box holds both). */
export const LOOP_NODE = { width: STEP_CARD.width, height: STEP_CARD.height, behind: 6 } as const

/** The card of a loop inside its box: the box less the outline behind it. */
const cardOf = (text: LoopNodeText): StepCardText => {
    const { line, width = LOOP_NODE.width, ...rest } = text
    return { ...rest, subtitle: line, width: width - LOOP_NODE.behind }
}

/** The layout box of a loop node at the width it is given: its card and the outline that shows behind it. Pass the props the node is drawn with. */
export const loopNodeBox = (text?: LoopNodeText): StepRowBox => ({
    width: text?.width ?? LOOP_NODE.width,
    height: (text === undefined ? LOOP_NODE.height : stepRowHeight(cardOf(text))) + LOOP_NODE.behind,
    ...(text === undefined ? {} : { isStacked: stepRowLines(cardOf(text)).isStacked, oneLine: stepRowWidth(cardOf(text)) + LOOP_NODE.behind }),
    ...(hasEditTag(text) ? { hasTag: true } : {}),
})

/** The ports of a loop node: `in` at its top-mid, `next` at its bottom-mid and, for an `until` whose tries may run out, `exhausted` at its right-mid. */
export const loopNodePorts = (variant: LoopVariant, text?: LoopNodeText): readonly LayoutPort[] => {
    const { width, height } = loopNodeBox(text)
    const ports: LayoutPort[] = [{ id: "in", side: "NORTH", at: { x: width / 2, y: 0 } }, { id: "next", side: "SOUTH", at: { x: width / 2, y: height } }]
    if (variant === "until") ports.push({ id: "exhausted", side: "EAST", at: { x: width, y: height / 2 } })
    return ports
}
