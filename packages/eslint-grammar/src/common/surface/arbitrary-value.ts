/**
 * `no-arbitrary-value`: a size in a class is a whole step of the scale (`w-40`). The other right ways, a length in brackets (`w-[173px]`) and half a step
 * (`h-2.5`), are not ours: they match nothing else on any screen and do not move when the scale moves.
 *
 * WHAT IT LETS THROUGH: a gap, a padding and a margin, which `no-spacing-utility` refuses whole, and a class string the reader cannot follow.
 */
import type { Rule as EslintRule } from "eslint"
import { defineFamilyRules } from "../../lib/rule-contract.ts"
import { classTextVisitors } from "../../shared/class-text.ts"
import { eslintRules } from "../../shared/eslint-boundary.ts"
import { exemptFragmentRules } from "../../shared/fragment.ts"
import { defineRule } from "../../shared/rule.ts"

const OFF_THE_SCALE = /\b(?:(?:size|w|h|min-w|min-h|max-w|max-h)-(?:\[[^\]]+\]|\d+\.\d+)|(?:inset|inset-x|inset-y|top|bottom|left|right|start|end)-\d+\.\d+)/

/** A size is a whole step of the scale. */
export const noArbitraryValue = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A size class is a whole step of the scale: no bracketed length and no half step." },
    schema: [],
    messages: {
      length: "`{{cls}}` is off the scale: it matches nothing else on any screen and does not move when the scale moves. Use the nearest whole step, or the size prop of the Grammar component.",
    },
  },
  create(context) {
    return classTextVisitors(context, (node, text) => {
      const length = OFF_THE_SCALE.exec(text ?? "")
      if (length !== null) context.report({ node, messageId: "length", data: { cls: length[0] } })
    })
  },
})

/** The rules of this file, by name. */
export const rules: Readonly<Record<string, EslintRule.RuleModule>> = defineFamilyRules(eslintRules(exemptFragmentRules({ "no-arbitrary-value": noArbitraryValue })), "contexts/code/fe.md")
