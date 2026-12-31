/** StarCi scale and theme-token choices; ownership follows contexts/code/fe.md. */
import type { Rule } from "eslint"
import { classTextVisitors } from "../../shared/class-text.ts"
import { defineFamilyRules, defineRule } from "../../lib/rule-contract.ts"
import { leavesFragments } from "../../lib/leaves-fragments.ts"

/**
 * A fractional step, in any family that measures.
 *
 * The rungs are whole and unevenly spaced, so half of one is not "between two rungs" - it is off
 * the ladder, and it will match nothing else on any screen.
 */
const FRACTIONAL =
  /\b(?:gap|gap-x|gap-y|p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|space-x|space-y|inset|top|bottom|left|right|size|w|h)-\d+\.\d+\b/

/** A fractional step is off the ladder, not between two rungs. */
export const noFractionalStep: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A measurement takes a whole rung; a fractional step is off the scale." },
    schema: [],
    messages: {
      fractional:
        "`{{cls}}` is half a rung. The scale is whole steps, unevenly spaced, so this is not between two rungs - it is off the ladder, and it will match nothing else on any screen. Use the nearest rung; there is no case where the right answer is half of one.",
    },
  },
  create(context) {
    return classTextVisitors(context, (node, text) => {
      if (!text) return
      const hit = text.match(FRACTIONAL)
      if (hit) context.report({ node, messageId: "fractional", data: { cls: hit[0] } })
    })
  },
})

/** StarCi scale rules, bound to their knowledge owner. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "no-fractional-step": noFractionalStep,
})

defineFamilyRules(rules, "packages/hfs/catalog/rule/fe-ui/fe-style-token-only.yaml")

