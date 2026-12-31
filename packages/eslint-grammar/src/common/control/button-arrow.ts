import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../../shared/scope.ts"
import { defineRule } from "../../lib/rule-contract.ts"
import type { SourceView } from "../../lib/types.ts"
import { attributeOf, descendants, elementOf, grammarBindings } from "../../lib/row-context.ts"
import { leavesFragments } from "../../lib/leaves-fragments.ts"
import { literalTexts, NOT_TEXT_ATTRIBUTE, TYPED_ARROW } from "../../shared/typed-marks.ts"

/**
 * The button arrow law (`FE_BUTTON_ARROW`): a Button that leads somewhere ends with `endArrow`; a Button that does something
 * starts with a `startGlyph`. The arrow of a destination is the Grammar's own (it slides toward the reading end on hover and is
 * mirrored in RTL); a typed `→` or a passed-in arrow icon does neither.
 *
 * WHAT IT READS. A `Button` bound to `@starci/grammar` (a typed arrow or `›` in a label is `no-typed-arrow`, below; `endArrow` with a start icon is refused
 * by the Button's type):
 *   - an `endContent` that is an arrow: an element named `Arrow*` or `ChevronRight*`, or any element whose `source` / `glyph` / `name`
 *     is such an identifier or a string that names `arrow`, `chevron-right` or `chevron-end`.
 * `Button` takes the label as its children only, so no string label prop exists to read. `IconButton` has no label to type an arrow
 * in and no `endArrow`; `TextAction` takes `endContent` but not `endArrow`, so neither is judged.
 */

/** A glyph or icon name that is an arrow or an end-pointing chevron, whatever its case and separators. */
const isArrowName = (name: string): boolean => {
  const flat = name.toLowerCase().replace(/[^a-z0-9]/gu, "")
  return flat.includes("arrow") || /chevron(?:double)?(?:right|end)/u.test(flat)
}

const nameOfElement = (opening: TSESTree.JSXOpeningElement): string | null => {
  const name = opening.name
  if (name.type === "JSXIdentifier") return name.name
  if (name.type === "JSXMemberExpression") return name.property.name
  return null
}

/** True when the value of a prop names an arrow: an identifier (`ArrowRightIcon`) or a string (`"arrow-right"`). */
const valueNamesArrow = (value: TSESTree.JSXAttribute["value"]): boolean => {
  if (value == null) return false
  if (value.type === "Literal") return typeof value.value === "string" && isArrowName(value.value)
  if (value.type !== "JSXExpressionContainer") return false
  const expression = value.expression
  if (expression.type === "Identifier") return isArrowName(expression.name)
  if (expression.type === "Literal") return typeof expression.value === "string" && isArrowName(expression.value)
  return false
}

/** Whether an `endContent` expression holds an arrow element. */
export const endContentIsArrow = (container: TSESTree.JSXExpressionContainer, source: SourceView): boolean => {
  for (const node of descendants(container, source)) {
    if (node.type !== "JSXOpeningElement") continue
    const name = nameOfElement(node)
    if (name !== null && isArrowName(name)) return true
    for (const attribute of node.attributes) {
      if (attribute.type === "JSXAttribute" && attribute.name.type === "JSXIdentifier" && ["source", "glyph", "name"].includes(attribute.name.name) && valueNamesArrow(attribute.value)) return true
    }
  }
  return false
}

/** A Button that leads somewhere ends with `endArrow`, never with an arrow icon of its own. */
export const buttonArrow: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "FE_BUTTON_ARROW: a Button that leads somewhere ends with `endArrow`; one that does something starts with `startGlyph`." },
    schema: [],
    messages: {
      endContent:
        "The Button passes an arrow icon as `endContent`. A Button that leads somewhere takes `endArrow` (the Grammar arrow that slides on hover and is mirrored in RTL). Replace the `endContent` arrow with `endArrow`.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    let bound: ReadonlyMap<string, string> = new Map()
    return {
      Program(program: TSESTree.Program) {
        bound = grammarBindings(program)
      },
      JSXElement(element: TSESTree.JSXElement) {
        const opening = element.openingElement
        if (elementOf(opening, bound).grammar !== "Button") return
        const endContent = attributeOf(opening, "endContent")
        if (endContent?.value?.type === "JSXExpressionContainer" && endContentIsArrow(endContent.value, context.sourceCode)) {
          context.report({ node: endContent, messageId: "endContent" })
        }
      },
    }
  },
})

/**
 * No typed arrow or check mark in ANY rendered text (`FE_NO_TYPED_ARROW`). In product source, JSX text, a string or template literal
 * rendered as a child (and the branches of a conditional), and a string attribute that is rendered text (`label`, `title`, `aria-label`,
 * `description`, ...) holding an arrow or a check or cross character is an error: direction is the Grammar's arrow or link icon, `Link`'s own
 * arrow or `Button endArrow`; a check or a cross is the Heroicons outline check or x through the Grammar (an `InlineStatus`, an `Icon`). i18n message values are JSON the lint does not read; the content concept (contexts/ui/screen.md) holds them.
 */
export const noTypedArrow: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "FE_NO_TYPED_ARROW: no typed arrow or check mark in rendered text; direction or a mark is a Grammar icon, Link's arrow or Button endArrow." },
    schema: [],
    messages: {
      typed:
        "Rendered text types an arrow or a mark (`{{text}}`). Direction is shown by the Grammar: `Button endArrow`, `Link`'s own arrow, or the Grammar arrow or chevron icon; they slide on hover and mirror in RTL. A check or a cross is the Heroicons outline check or x (an `InlineStatus`, an `Icon`). Remove the character.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    const report = (node: TSESTree.Node, text: string): void => {
      const found = TYPED_ARROW.exec(text)
      if (found) context.report({ node, messageId: "typed", data: { text: found[0] } })
    }
    return {
      JSXElement(element: TSESTree.JSXElement) {
        for (const child of element.children) for (const { node, text } of literalTexts(child)) report(node, text)
      },
      JSXFragment(fragment: TSESTree.JSXFragment) {
        for (const child of fragment.children) for (const { node, text } of literalTexts(child)) report(node, text)
      },
      JSXAttribute(attribute: TSESTree.JSXAttribute) {
        if (attribute.name.type !== "JSXIdentifier" || NOT_TEXT_ATTRIBUTE.test(attribute.name.name)) return
        for (const { node, text } of literalTexts(attribute.value)) report(node, text)
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "button-arrow": buttonArrow,
  "no-typed-arrow": noTypedArrow,
})
