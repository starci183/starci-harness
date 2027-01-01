import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../../shared/scope.ts"
import { grammarName } from "../../lib/grammar-jsx.ts"
import { defineRule } from "../../lib/rule-contract.ts"
import type { Context, Node } from "../../lib/types.ts"
import { leavesFragments } from "../../lib/leaves-fragments.ts"

/**
 * ROWS IN A SECTION OR AN OBJECT CARD (ROWS-IN-CARD). Key-value rows (`DescriptionList`) stand in a `Section`
 * (the facts or the disclosures of a collection, flat on the surface) or in the body of an object card (a `SurfaceCard` of body kind: the facts of ONE
 * object beside its name or a control). A row primitive written bare, with neither around it, is the repeated bug of rows with no head and no place.
 *
 * WHAT IT READS. In product source, a Grammar `DescriptionList` that no `SurfaceCard` or `Section` of the same file encloses. A row
 * primitive passed as a JSX attribute value (`body={<DescriptionList/>}`) is judged where the receiving component draws it.
 *
 * THE FACTS OF A BODY. A `density="compact"` list that follows other content in its container is the facts under the words of a card somebody else heads (the
 * confirmation in a chat message, the description of an `Alert`): a `Section` there is one step too many (`gap-proximity`) and a region nobody asked for. Alone in
 * its container, or at the default density, it still needs its host.
 *
 * WHAT IT LEAVES ALONE. `ListBox` (a selectable list pane and a menu are navigation, not rows of data: no static signal tells them apart), a row primitive another
 * file wraps (a file whose only job is to return the rows is flagged here: wrap it in the `Section` or the object card in the same file), and non-product source.
 * A card whose ONLY content is the rows is `card-is-object`.
 */

const ROWS: ReadonlySet<string> = new Set(["DescriptionList"])
const HOSTS: ReadonlySet<string> = new Set(["SurfaceCard", "Section"])

/** True when the element sits inside a Grammar `Section` or `SurfaceCard` of this file, or inside a JSX attribute (the receiver draws it). */
const isHosted = (context: Context, opening: TSESTree.JSXOpeningElement): boolean => {
  let previous: Node = opening
  for (let current: Node | null | undefined = opening.parent?.parent; current !== undefined && current !== null; previous = current, current = current.parent) {
    if (current.type === "JSXAttribute") return true
    if (current.type !== "JSXElement") continue
    if (previous === current.openingElement) continue
    const name = grammarName(context, current.openingElement)
    if (name !== null && HOSTS.has(name)) return true
  }
  return false
}

/** True when a compact list follows other content in its container: the facts under the words of a card. */
const isFactsOfBody = (opening: TSESTree.JSXOpeningElement): boolean => {
  const isCompact = opening.attributes.some((attribute) => attribute.type === "JSXAttribute" && attribute.name.name === "density" && attribute.value?.type === "Literal" && attribute.value.value === "compact")
  if (!isCompact) return false
  // the list may stand behind a condition: the child of the container is the expression that holds it
  let child: Node = opening.parent
  while (child.parent !== undefined && child.parent !== null && child.parent.type !== "JSXElement" && child.parent.type !== "JSXFragment") child = child.parent
  const container = child.parent
  if (container?.type !== "JSXElement") return false
  const before = container.children.slice(0, container.children.findIndex((each) => each === child))
  return before.some((each) => each.type === "JSXElement" || (each.type === "JSXExpressionContainer" && each.expression.type !== "JSXEmptyExpression"))
}

/** Key-value and disclosure rows stand in a `Section` or in an object card. */
export const rowsInCard: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "ROWS-IN-CARD: a DescriptionList stands in a Section or in the body of an object SurfaceCard." },
    schema: [],
    messages: {
      bare: "A `{{name}}` stands with no `Section` or object card around it. Key-value and disclosure rows stand flat in a `Section` (`<Section title ...><DescriptionList isDivided items={...} /></Section>`), or, as the facts of ONE object, in the body of that object's `SurfaceCard`; a plain list of rows is `Section kind=\"list\"`.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    return {
      JSXOpeningElement(opening: TSESTree.JSXOpeningElement) {
        const name = grammarName(context, opening)
        if (name === null || !ROWS.has(name)) return
        if (isHosted(context, opening) || isFactsOfBody(opening)) return
        context.report({ node: opening as never, messageId: "bare", data: { name } })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "rows-in-card": rowsInCard,
})
