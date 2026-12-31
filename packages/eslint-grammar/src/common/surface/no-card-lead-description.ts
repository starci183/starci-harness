import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../../shared/scope.ts"
import { attributeOf, elementNameOf, grammarName, renderedChildren, stringProp } from "../../lib/grammar-jsx.ts"
import { defineFamilyRules, defineRule } from "../../lib/rule-contract.ts"
import type { Context, Node } from "../../lib/types.ts"
import { leavesFragments } from "../../lib/leaves-fragments.ts"

/**
 * NO CARD LEAD DESCRIPTION. A card head is its label, a count chip, one fact and one end action: it has NO description. The
 * words that explain a card's data go in the card's `note` (a legend, a source, a period); the words that explain a row are that row's own subtitle (a `ListRow` subtitle of a
 * `Section kind="list"`, or an option `description` of a `RadioGroup`). A free-standing muted line placed directly above a card (the title + description + card pattern) is the same description drawn by hand.
 *
 * WHAT IT READS. In product source, a Grammar `Text` with `tone="muted"` that is the sibling written IMMEDIATELY BEFORE a Grammar `SurfaceCard` in the same children list, and a
 * `description` on a `SurfaceCard` (not a tile) that has a `label`.
 *
 * WHAT IT LEAVES ALONE. A muted `Text` anywhere else (inside a card, between two cards, below a card), a native `<p>`, and any `Text` with another tone: no static signal tells
 * those apart from a legend or a body line, so the rule stays on the one pattern that is certain.
 */

const isMutedText = (context: Context, node: Node): boolean => {
  if (node.type !== "JSXElement") return false
  return grammarName(context, node.openingElement) === "Text" && stringProp(node.openingElement, "tone") === "muted"
}

const isCard = (context: Context, node: Node | undefined): boolean =>
  node !== undefined && node.type === "JSXElement" && elementNameOf(node) !== null && grammarName(context, node.openingElement) === "SurfaceCard"

/** No free-standing description line directly above a SurfaceCard. */
export const noCardLeadDescription: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A card has no lead description; the line goes in a row subtitle or the card `note`." },
    schema: [],
    messages: {
      lead: "A muted `Text` stands directly above a `SurfaceCard` as its description. A card has no description: put the line in the row subtitle (a `ListRow` subtitle of a `Section kind=\"list\"`, or an option `description` of a `RadioGroup`) or, if it explains the card's data (a legend, a source, a period), in the card `note`.",
      labelled: "A labelled `SurfaceCard` with a `description`: a card's label has no line under it. Put the line under the card as its `note`.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    const check = (children: readonly TSESTree.JSXChild[]): void => {
      const rendered = renderedChildren(children)
      rendered.forEach((child, index) => {
        if (!isMutedText(context, child)) return
        if (!isCard(context, rendered[index + 1])) return
        context.report({ node: child as never, messageId: "lead" })
      })
    }
    return {
      JSXOpeningElement(opening: TSESTree.JSXOpeningElement) {
        const description = attributeOf(opening, "description")
        if (description === undefined || attributeOf(opening, "label") === undefined || grammarName(context, opening) !== "SurfaceCard" || stringProp(opening, "kind") === "tile") return
        context.report({ node: description as never, messageId: "labelled" })
      },
      JSXElement(node: TSESTree.JSXElement) { check(node.children) },
      JSXFragment(node: TSESTree.JSXFragment) { check(node.children) },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "no-card-lead-description": noCardLeadDescription,
})

defineFamilyRules(rules, "packages/eslint-grammar/docs/no-card-lead-description.md")

