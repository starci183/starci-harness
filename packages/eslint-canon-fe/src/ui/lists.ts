/**
 * The rules that hold `lists.md` (HFS `fe-size-and-state-budget` `FE_SIZE_AND_STATE_BUDGET`, sub-check `FE_LIST_KEY`).
 *
 * A LIST IS ITEMS WITH IDENTITY. React reconciles a rendered list by `key`: the key is how it knows
 * that the third row is still the third row after the first was deleted. With no key React falls
 * back to position, with an index key it says position is identity, and either way a deleted row
 * hands its state (an open menu, a half-typed input, a focus ring) to its neighbour. Nothing fails a
 * type check and the bug appears only on the second interaction, on a real list.
 *
 * WHAT COUNTS AS A LIST. A `.map` callback that returns JSX. A static array written in place
 * (`[0, 1, 2].map(...)`) or a callback that ignores its item (`(_, index) => ...`, a skeleton) has no identity to lose, so an index key there is fine.
 *
 * THE MEMO TAX. A component prop written as `{{ ... }}` or `[...]` inside a `.map` callback is a new
 * object per row per render, so `memo` on the row never hits and the whole list re-renders on every
 * keystroke of its parent. Hoist the constant, or build it once above the map.
 */

import type { TSESTree } from "@typescript-eslint/utils"
import { defineRule, type Node, type Recommended, type Rules } from "../lib/rule.ts"
import { attributeValue, calleeName, isFunction } from "../lib/ast.ts"
import { exemptFragmentRules } from "../lib/fragment.ts"

/** `.map(callback)` where the callback is written inline; the call node, else null. */
/** A function written inline as a callback. */
type Callback = TSESTree.FunctionExpression | TSESTree.ArrowFunctionExpression

const mapCallback = (call: Node): Callback | null => {
  if (call.type !== "CallExpression" || call.callee.type !== "MemberExpression" || call.callee.computed) return null
  if (call.callee.property.type !== "Identifier" || call.callee.property.name !== "map") return null
  const receiver = calleeName(call.callee.object)
  if (receiver !== null && /(?:^|\.)Children$/.test(receiver)) return null
  const callback = call.arguments[0]
  return callback && isFunction(callback) ? callback : null
}

/** True for `<Component>` and `<a.B>`, false for a DOM tag: only a component can be memoised. */
const isComponentTag = (opening: TSESTree.JSXOpeningElement): boolean => {
  if (opening.name.type === "JSXMemberExpression") return true
  return opening.name.type === "JSXIdentifier" && /^[A-Z]/.test(opening.name.name)
}

/** True when the nearest function around `node` is a `.map` callback. */
const insideMapCallback = (node: Node): boolean => {
  for (let current: Node | undefined = node.parent; current; current = current.parent) {
    if (!isFunction(current)) continue
    return current.parent?.type === "CallExpression" && current.parent.arguments[0] === current && mapCallback(current.parent) === current
  }
  return false
}

/** A component in a mapped list gets no object or array literal for a prop. */
export const noInlineLiteralPropInList = defineRule({
  meta: {
    type: "problem",
    docs: { description: "No object or array literal as a prop of a component rendered inside `.map`." },
    schema: [],
    messages: {
      literal:
        "`{{prop}}` is an object or array literal written inside `.map`: a new value per row per render, so a memoised row never hits and the whole list re-renders on every parent update. Hoist it to a constant above the component, or build it once before the map.",
    },
  },
  create(context) {
    return {
      JSXAttribute(node) {
        const opening = node.parent
        if (!opening || opening.type !== "JSXOpeningElement" || !isComponentTag(opening)) return
        if (node.name.type !== "JSXIdentifier" || node.name.name === "key") return
        const value = attributeValue(node)
        if (!value || (value.type !== "ObjectExpression" && value.type !== "ArrayExpression")) return
        if (value.type === "ArrayExpression" && value.elements.length === 0) return
        if (!insideMapCallback(node)) return
        context.report({ node, messageId: "literal", data: { prop: node.name.name } })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules = exemptFragmentRules({
  "no-inline-literal-prop-in-list": noInlineLiteralPropInList,
} satisfies Rules)

/** Every rule is an error. */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error" as const]))
