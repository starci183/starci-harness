import type { LayoutPort } from "../layout.js"
import { stepTextWidth, type TextWidth } from "../stepCardSize.js"

// The size and port of a jump: plain values, which a server component can read too.

/**
 * THE JUMP of a step graph: a road that goes back to an earlier step is no long wire up the graph. It ends, at the foot of its own column, in a small pill that
 * says where it goes ("Back to: Draft the reply"); pressing it takes the reader there. `width` is its room when nothing measured its words, `most` the most
 * it takes, `inset` the space beside them.
 */
export const STEP_JUMP = { width: 200, most: 280, height: 28, inset: 12 } as const

/** The id prefix `layoutSteps` gives a jump: `jump:<link id>`. */
export const JUMP_PREFIX = "jump:"

/** The width of a jump that says `words` (a little over them, for a page whose font comes in late), never over `STEP_JUMP.most`. */
export const stepJumpWidth = (words: string, measure: TextWidth = stepTextWidth): number => Math.min(STEP_JUMP.most, Math.ceil(measure(words, 12, 400) * 1.04) + 2 * STEP_JUMP.inset + 2)

/** The one port of a jump: `in` at its top-mid. A jump has no way out. */
export const stepJumpPorts = (width: number = STEP_JUMP.width): readonly LayoutPort[] => [{ id: "in", side: "NORTH", at: { x: width / 2, y: 0 } }]
