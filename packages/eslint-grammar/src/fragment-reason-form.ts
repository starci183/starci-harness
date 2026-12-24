import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isGrammarFragment } from "./shared/fragment.ts"
import { isProductSource } from "./shared/scope.ts"
import { defineFamilyRules, defineRule } from "./lib/rule-contract.ts"

/**
 * The Fragment reason-form law (Discipline 6, contexts/update/grammar/README.md law 8):
 * `<Fragment reason="...">` is permitted only for depicting another company's product (for example
 * `external: ChatGPT`, `external: Claude`, `external: Zalo`, `external: phone apps`) or a third-party
 * embedded editor (`external: Tiptap`, `external: Monaco`). Interim `"needs Grammar: ..."` reasons,
 * generic descriptions, blank strings, and dynamic expressions are forbidden: when Grammar is missing
 * a component or fact prop, add it to Grammar first and compose it in the app.
 *
 * WHAT IT READS. Every Grammar `Fragment` element (`Fragment`, any import alias such as `GrammarFragment`,
 * or a namespace member such as `G.Fragment`; never React's `Fragment` or `<>`). Its `reason` attribute
 * must be a static string literal matching `^external: [A-Za-z0-9].+` with no leading or trailing
 * whitespace and no `"needs Grammar"` text.
 *
 * WHERE IT APPLIES. Product source (`isProductSource`), including nested `<Fragment>` regions.
 */

/** Exact allowed form for a Fragment `reason`: `external: <product>` (at least two characters starting with alphanumeric). */
export const EXTERNAL_FRAGMENT_REASON: RegExp = /^external: [A-Za-z0-9].+$/u

/** Forbidden interim marker: `"needs Grammar"` is never allowed in a Fragment reason. */
const NEEDS_GRAMMAR = /\bneeds\s+grammar\b/iu

/** The statically known text of an attribute value; null when computed or non-string. */
const literalText = (value: TSESTree.JSXAttribute["value"]): string | null => {
  if (value === null) return null
  const node = value.type === "JSXExpressionContainer" ? value.expression : value
  if (node.type === "Literal") return typeof node.value === "string" ? node.value : null
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) return node.quasis[0]?.value.cooked ?? ""
  return null
}

/** True when a static Fragment `reason` string satisfies Discipline 6 (`external: <product>`). */
export const isValidExternalFragmentReason = (reason: string): boolean => {
  if (reason !== reason.trim()) return false
  if (NEEDS_GRAMMAR.test(reason)) return false
  return EXTERNAL_FRAGMENT_REASON.test(reason)
}

/** Every Grammar `<Fragment>` reason must be a static literal of the form `external: <product>`. */
export const fragmentReasonForm: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "A Grammar Fragment `reason` must be a static string literal matching `^external: [A-Za-z0-9].+` (another company's product only; never \"needs Grammar\" or an interim description).",
    },
    schema: [],
    messages: {
      nonLiteral:
        "`<Fragment>` requires a static string literal `reason=\"external: <product>\"` (for example `reason=\"external: ChatGPT\"`). Missing, spread, or dynamic `reason` values are forbidden.",
      needsGrammar:
        "`\"needs Grammar\"` is forbidden in `<Fragment reason>` (Discipline 6 / Law 8: no interim). Add the missing component or fact prop to Grammar first, then compose it here instead of using `<Fragment>`.",
      invalidForm:
        "`<Fragment reason=\"{{reason}}\">` must match `^external: [A-Za-z0-9].+` (depicting another company's product, such as `external: ChatGPT`, `external: Claude`, `external: Zalo`, or `external: phone apps`). NIVO's own screens and UI must compose Grammar components instead of `<Fragment>`.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    return {
      JSXOpeningElement(node) {
        if (node.parent.type !== "JSXElement" || !isGrammarFragment(context, node.parent)) return
        const reason = node.attributes.find(
          (entry): entry is TSESTree.JSXAttribute =>
            entry.type === "JSXAttribute" && entry.name.type === "JSXIdentifier" && entry.name.name === "reason",
        )
        const text = reason === undefined ? null : literalText(reason.value)
        if (text === null) {
          context.report({ node: reason ?? node, messageId: "nonLiteral" })
          return
        }
        if (NEEDS_GRAMMAR.test(text)) {
          context.report({ node: reason ?? node, messageId: "needsGrammar" })
          return
        }
        if (!isValidExternalFragmentReason(text)) {
          context.report({ node: reason ?? node, messageId: "invalidForm", data: { reason: text } })
        }
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = {
  "fragment-reason-form": fragmentReasonForm,
}

defineFamilyRules(rules, "contexts/code/fe/ui.md#fe-ui-1-compose-the-selected-grammar-the-app-makes-no-visual-choice")

/** Every rule of this law is an error. */
export const recommended: Record<string, "error"> = Object.fromEntries(
  Object.keys(rules).map((name): [string, "error"] => [`starci-grammar/${name}`, "error"]),
)
