import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isGrammarFragment } from "../shared/fragment.ts"
import { isProductSource } from "../shared/scope.ts"
import { defineFamilyRules, defineRule } from "../lib/rule-contract.ts"

/**
 * The Fragment reason-form law (Discipline 6, contexts/grammar/rule/change/app.gap):
 * `<Fragment reason="...">` is permitted for two things only, and the reason says which:
 *   - `external: <product>`: depicting another company's product (`external: ChatGPT`, `external: Zalo`, `external: phone apps`) or a third-party
 *     embedded editor (`external: Tiptap`, `external: Monaco`);
 *   - `own: <the thing only this page has>`: the one drawing no other page has (`own: seat map of the hall`). `own:` once a page; a second page
 *     that needs it asks the Grammar for a component.
 * Interim `"needs Grammar: ..."` reasons, generic descriptions, blank strings, and dynamic expressions are forbidden: when a component or a fact prop
 * that other pages would use is missing, add it to Grammar first and compose it in the app.
 *
 * WHAT IT READS. Every Grammar `Fragment` element (`Fragment`, any import alias such as `GrammarFragment`,
 * or a namespace member such as `G.Fragment`; never React's `Fragment` or `<>`). Its `reason` attribute
 * must be a static string literal matching `^(external|own): [A-Za-z0-9].+` with no leading or trailing
 * whitespace and no `"needs Grammar"` text. That `own:` stands once a page is read in review, not here: a rule sees one file.
 *
 * WHERE IT APPLIES. Product source (`isProductSource`), including nested `<Fragment>` regions.
 */

/** The two allowed forms of a Fragment `reason`: `external: <product>` or `own: <thing>` (at least two characters starting with alphanumeric). */
export const FRAGMENT_REASON: RegExp = /^(?:external|own): [A-Za-z0-9].+$/u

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

/** True when a static Fragment `reason` string satisfies Discipline 6 (`external: <product>` or `own: <thing>`). */
export const isValidFragmentReason = (reason: string): boolean => {
  if (reason !== reason.trim()) return false
  if (NEEDS_GRAMMAR.test(reason)) return false
  return FRAGMENT_REASON.test(reason)
}

/** Every Grammar `<Fragment>` reason must be a static literal of the form `external: <product>` or `own: <thing>`. */
export const fragmentReasonForm: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "A Grammar Fragment `reason` must be a static string literal `external: <product>` (another company's product) or `own: <the thing only this page has>`; never \"needs Grammar\" or an interim description.",
    },
    schema: [],
    messages: {
      nonLiteral:
        "`<Fragment>` requires a static string literal `reason=\"external: <product>\"` or `reason=\"own: <the thing only this page has>\"`. Missing, spread, or dynamic `reason` values are forbidden.",
      needsGrammar:
        "`\"needs Grammar\"` is forbidden in `<Fragment reason>` (Discipline 6 / Law 8: no interim). Add the missing component or fact prop to Grammar first, then compose it here instead of using `<Fragment>`.",
      invalidForm:
        "`<Fragment reason=\"{{reason}}\">` must be `external: <product>` (another company's product, such as `external: Zalo`) or `own: <the thing only this page has>`. `own:` once a page; a second page that needs it asks the Grammar for a component.",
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
        if (!isValidFragmentReason(text)) {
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

defineFamilyRules(rules, "contexts/code/fe/ui/compose-grammar.yaml")

/** Every rule of this law is an error. */
export const recommended: Record<string, "error"> = Object.fromEntries(
  Object.keys(rules).map((name): [string, "error"] => [`starci-grammar/${name}`, "error"]),
)
