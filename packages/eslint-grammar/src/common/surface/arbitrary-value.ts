/** Universal closed-token discipline, independent of a Grammar scale. */
import { classTextVisitors } from "../../shared/class-text.ts"
import { defineRule } from "../../shared/rule.ts"
import type { Rule as EslintRule } from "eslint"
import { eslintRules } from "../../shared/eslint-boundary.ts"
import { exemptFragmentRules } from "../../shared/fragment.ts"
import { defineFamilyRules } from "../../lib/rule-contract.ts"

/** A bracketed length: a value chosen once, for one screen, findable by nobody. */
const ARBITRARY_LENGTH =
  /\b(?:gap|gap-x|gap-y|p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|space-x|space-y|size|w|h|min-w|min-h|max-w|max-h)-\[[^\]]+\]/

/** A raw colour, which escapes the semantic palette even when it matches it today. */
const RAW_COLOUR = /\b(?:text|bg|border|ring|from|to|via|fill|stroke|shadow|decoration)-\[#[0-9a-fA-F]/

/** An arbitrary value escapes the system, whatever it happens to evaluate to. */
export const noArbitraryValue = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Bracketed lengths and raw colours escape the closed vocabulary." },
    schema: [],
    messages: {
      length:
        "`{{cls}}` is a value chosen once, for one screen. Even where it happens to equal a rung, nobody searching the scale can find it and it does not move when the scale moves. Use a member of the vocabulary, or add one deliberately.",
      colour:
        "`{{cls}}` is a raw colour, outside the semantic palette. A colour named for what it MEANS follows the theme; one named for what it is stays the same in a theme where it is wrong.",
    },
  },
  create(context) {
    return classTextVisitors(context, (node, text) => {
      if (!text) return
      const length = text.match(ARBITRARY_LENGTH)
      if (length) context.report({ node, messageId: "length", data: { cls: length[0] } })
      const colour = text.match(RAW_COLOUR)
      if (colour) context.report({ node, messageId: "colour", data: { cls: colour[0] } })
    })
  },
})

/** Rules of universal token discipline. */
export const rules: Readonly<Record<string, EslintRule.RuleModule>> = defineFamilyRules(eslintRules(exemptFragmentRules({ "no-arbitrary-value": noArbitraryValue })), "contexts/code/fe.md")
