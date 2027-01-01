/**
 * A `style` handed to an element is refused whole by `no-raw-brand-value`: what stands inside it is not reported a second time. The one it takes hands
 * numbers the browser measured to the sheet of a `<Fragment>`, as custom properties; what stands inside that one is judged like any other text.
 */
import type { TSESTree } from "@typescript-eslint/utils"
import { inFragment } from "./fragment.ts"
import { keyText, unwrapped, variableOf, type NameContext } from "./names.ts"

type Context = NameContext & Parameters<typeof inFragment>[0]

/** Whether a `style` value is an object, written in place or held by a `const` of the file, with custom properties (`--name`) and nothing else. */
const holdsOnlyCustomProperties = (context: Context, value: TSESTree.Node): boolean => {
  const expression = unwrapped(value)
  if (expression.type === "Identifier") {
    const definition = variableOf(context, expression)?.defs[0]
    if (definition?.type !== "Variable" || definition.parent.kind !== "const" || definition.node.id !== definition.name || definition.node.init === null) return false
    const held = unwrapped(definition.node.init)
    return held.type === "ObjectExpression" && holdsOnlyCustomProperties(context, held)
  }
  return expression.type === "ObjectExpression" && expression.properties.length > 0
    && expression.properties.every((property) => property.type === "Property" && !property.computed && keyText(property.key)?.startsWith("--") === true)
}

/** Whether a `style` attribute only hands measured values to the sheet of the `<Fragment>` it stands in. */
export const handsMeasures = (context: Context, attribute: TSESTree.JSXAttribute): boolean =>
  attribute.value?.type === "JSXExpressionContainer" && inFragment(context, attribute) && holdsOnlyCustomProperties(context, attribute.value.expression)

/** Whether a node lies inside the value of a refused `style` attribute, or inside the `style` of a spread onto an element. */
export const inRefusedStyle = (context: Context, node: TSESTree.Node): boolean => {
  let child: TSESTree.Node = node
  for (let current: TSESTree.Node | undefined = node.parent; current; child = current, current = current.parent) {
    if (current.type === "JSXAttribute") {
      return current.name.type === "JSXIdentifier" && current.name.name === "style" && child === current.value && !handsMeasures(context, current)
    }
    if (current.type === "Property" && !current.computed && child === current.value && current.parent.parent?.type === "JSXSpreadAttribute"
      && current.key.type === "Identifier" && current.key.name === "style") return true
  }
  return false
}
