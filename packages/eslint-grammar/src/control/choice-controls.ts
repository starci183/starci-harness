import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../shared/scope.ts"
import { defineFamilyRules, defineRule } from "../lib/rule-contract.ts"
import { leavesFragments } from "../lib/leaves-fragments.ts"
/**
 * The rules that hold the one-way-to-choose law (HFS `fe-grouped-choice-control`, `FE_GROUPED_CHOICE_CONTROL`). Two or more adjacent `Button` or
 * `IconButton` elements (or one written in a `.map`) that carry `aria-pressed`, `isSelected` or `isActive` are joined buttons
 * acting as tabs, a pill toggle ("This month / Last month"). A switch between views or periods of one block is `Tabs` (the
 * primary underline) in the `filter` row of the block's `Section` (a mode or period pill is `Section action`); a form value is a
 * `Select` or a `RadioGroup`; a button holds a command, never a selection state.
 */

/** The element name of a JSX opening element (`Tabs`, or `Grammar.Tabs` as `Tabs`). */
const elementName = (opening: TSESTree.JSXOpeningElement): string | null => {
  const name = opening.name
  if (name.type === "JSXIdentifier") return name.name
  if (name.type === "JSXMemberExpression") return name.property.name
  return null
}

/** The buttons whose pressed or selected state makes a set of them a switch. */
const BUTTON_COMPONENTS = new Set(["Button", "IconButton"])
const SELECTION_ATTRIBUTES = new Set(["aria-pressed", "isSelected", "isActive"])

/** Whether an opening element is a Button or IconButton carrying a selection attribute. */
const isSelectionButton = (opening: TSESTree.JSXOpeningElement): boolean => {
  const name = elementName(opening)
  if (name === null || !BUTTON_COMPONENTS.has(name)) return false
  return opening.attributes.some((attribute) => attribute.type === "JSXAttribute" && attribute.name.type === "JSXIdentifier" && SELECTION_ATTRIBUTES.has(attribute.name.name))
}

type Candidate = { readonly opening: TSESTree.JSXOpeningElement; readonly inMap: boolean }

/** The selection buttons a child position renders, read through conditionals, `&&` and `.map`. */
const selectionButtonsOf = (node: TSESTree.Node | null | undefined, inMap = false): Candidate[] => {
  if (node === null || node === undefined) return []
  switch (node.type) {
    case "JSXElement":
      return isSelectionButton(node.openingElement) ? [{ opening: node.openingElement, inMap }] : []
    case "JSXFragment":
      return node.children.flatMap((child) => selectionButtonsOf(child, inMap))
    case "JSXExpressionContainer":
      return selectionButtonsOf(node.expression, inMap)
    case "ConditionalExpression":
      return [...selectionButtonsOf(node.consequent, inMap), ...selectionButtonsOf(node.alternate, inMap)]
    case "LogicalExpression":
      return node.operator === "&&" ? selectionButtonsOf(node.right, inMap) : [...selectionButtonsOf(node.left, inMap), ...selectionButtonsOf(node.right, inMap)]
    case "CallExpression": {
      const callee = node.callee
      const method = callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier" ? callee.property.name : null
      const callback = node.arguments[0]
      if (method !== "map" || callback === undefined || (callback.type !== "ArrowFunctionExpression" && callback.type !== "FunctionExpression")) return []
      if (callback.body.type !== "BlockStatement") return selectionButtonsOf(callback.body, true)
      return callback.body.body.flatMap((statement) => (statement.type === "ReturnStatement" ? selectionButtonsOf(statement.argument, true) : []))
    }
    default:
      return []
  }
}

/** No joined buttons acting as tabs: two or more Buttons carrying a selection state are a view switch. */
export const noButtonViewSwitch: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`fe-grouped-choice-control`: no row of Buttons carrying aria-pressed, isSelected or isActive as a view switch; a switch between views or periods is Tabs in the `filter` row of the block's Section." },
    schema: [],
    messages: {
      switch: "Buttons that carry `{{attribute}}` side by side are a view switch drawn as joined buttons or pills. Switching between views or periods of one block is `Tabs` (the primary underline) in the `filter` row of the block's `Section`, or a pill (`Tabs appearance=\"primary\"`) in its `action`; choosing a form value is a `Select` or a `RadioGroup`; a `Button` holds a command, never a selection state.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    return {
      JSXElement(element: TSESTree.JSXElement) {
        const found = element.children.flatMap((child) => selectionButtonsOf(child))
        if (found.length < 2 && !found.some(({ inMap }) => inMap)) return
        for (const { opening } of found) {
          const attribute = opening.attributes.find((entry) => entry.type === "JSXAttribute" && entry.name.type === "JSXIdentifier" && SELECTION_ATTRIBUTES.has(entry.name.name))
          const named = attribute !== undefined && attribute.type === "JSXAttribute" && attribute.name.type === "JSXIdentifier" ? attribute.name.name : "aria-pressed"
          context.report({ node: opening, messageId: "switch", data: { attribute: named } })
        }
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "no-button-view-switch": noButtonViewSwitch,
})

defineFamilyRules(rules, "packages/hfs/catalog/rule/fe-ui/fe-grouped-choice-control.yaml")

/** Every rule of this law is an error. */
export const recommended: Record<string, "error"> = Object.fromEntries(Object.keys(rules).map((name): [string, "error"] => [`starci-grammar/${name}`, "error"]))
