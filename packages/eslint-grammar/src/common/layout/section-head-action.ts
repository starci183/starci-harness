import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../../shared/scope.ts"
import { attributeOf, grammarName, literalString } from "../../lib/grammar-jsx.ts"
import { defineRule } from "../../lib/rule-contract.ts"
import type { Context } from "../../lib/types.ts"
import { leavesFragments } from "../../lib/leaves-fragments.ts"
import { endContentIsArrow } from "../control/button-arrow.ts"

/**
 * THE SECTION HEAD (SECTION-HEAD-ACTION). A section's head is ONE row: the label (14, 500) and an optional count chip at the
 * start, and at the end at most ONE thing: a navigation `Link variant="head"` (the label then an arrow that slides on hover), an info `IconButton`,
 * or a border text `Button` ("Add provider"). The head never holds two commands.
 *
 * WHAT IT READS. A Grammar `Section` in product source whose `action` prop holds:
 *   - a Grammar `Button` that is not a `border` (the default look, or `variant="border"`; message `button`: a primary or a danger is refused; `size="lg"` is
 *     `one-control-size`'s);
 *   - a `Button` that carries an icon (`startContent`, `icon`, an `endContent` that is no arrow; message `icon`. An arrow as `endContent` is `button-arrow`'s,
 *     and the Button's type refuses `startGlyph` on a border Button);
 *   - more than one Grammar `Button`, `Link`, `IconButton` or `TextAction` (message `many`): the head has room for one.
 *
 * WHAT IT LEAVES ALONE. A `Section` with no `action`, an `action` that holds one Link, one IconButton or one border text Button, other components, and non-product source.
 */

const COMMANDS: ReadonlySet<string> = new Set(["Button", "Link", "IconButton", "TextAction"])
const ICON_PROPS = ["startContent", "endContent", "icon", "iconSource"] as const

type Found = { readonly name: string; readonly node: TSESTree.JSXOpeningElement }

/** Every Grammar command element an expression holds, in source order. */
const commandsIn = (context: Context, root: unknown): Found[] => {
  const found: Found[] = []
  const visit = (value: unknown): void => {
    if (value === null || typeof value !== "object") return
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry)
      return
    }
    const node = value as { type?: string; [key: string]: unknown }
    if (typeof node.type !== "string") return
    if (node.type === "JSXOpeningElement") {
      const opening = node as unknown as TSESTree.JSXOpeningElement
      const name = grammarName(context, opening)
      if (name !== null && COMMANDS.has(name)) found.push({ name, node: opening })
    }
    for (const [key, child] of Object.entries(node)) if (key !== "parent" && key !== "loc" && key !== "range") visit(child)
  }
  visit(root)
  return found
}

/** A section head holds one navigation Link, one info IconButton or one border small Button: no primary, no icon Button, no second command. */
export const sectionHeadAction: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "SECTION-HEAD-ACTION: a Section's head action is one Link variant=\"head\", one IconButton or one border text Button; never a primary Button, never more than one." },
    schema: [],
    messages: {
      button: "A `Button` in a `Section` head `action` must be a `border` (the default, or `variant=\"border\"`; an outlined pill at the end of the label row); a primary Button spends the view's one CTA. Navigation can also be a `Link variant=\"head\"`.",
      icon: "A `Button` in a `Section` head `action` has no icon (`{{prop}}`): the head's border Button is text only.",
      many: "A `Section` head holds at most ONE thing at its end (a `Link variant=\"head\"` or an info `IconButton`); this `action` holds {{count}} commands. Keep the one that navigates and move the rest into the body.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    return {
      JSXOpeningElement(opening: TSESTree.JSXOpeningElement) {
        if (grammarName(context, opening) !== "Section") return
        const action = attributeOf(opening, "action")
        if (action === undefined || action.value === null) return
        const commands = commandsIn(context, action.value)
        for (const command of commands) {
          if (command.name !== "Button") continue
          const variant = attributeOf(command.node, "variant")
          if (variant !== undefined && literalString(variant) !== "border") context.report({ node: command.node as never, messageId: "button" })
          const icon = ICON_PROPS.find((name) => {
            const attribute = attributeOf(command.node, name)
            if (attribute === undefined) return false
            return !(name === "endContent" && attribute.value?.type === "JSXExpressionContainer" && endContentIsArrow(attribute.value, context.sourceCode))
          })
          if (icon !== undefined) context.report({ node: command.node as never, messageId: "icon", data: { prop: icon } })
        }
        if (commands.length > 1) context.report({ node: action as never, messageId: "many", data: { count: String(commands.length) } })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "section-head-action": sectionHeadAction,
})
