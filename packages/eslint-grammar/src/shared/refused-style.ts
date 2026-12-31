/** A `style` handed to an element is refused whole by `no-raw-brand-value`: what stands inside it is not reported a second time. */
import type { TSESTree } from "@typescript-eslint/utils"

/** Whether a node lies inside the value of a `style` attribute, or inside the `style` of a spread onto an element. */
export const inRefusedStyle = (node: TSESTree.Node): boolean => {
  let child: TSESTree.Node = node
  for (let current: TSESTree.Node | undefined = node.parent; current; child = current, current = current.parent) {
    if (current.type === "JSXAttribute") return current.name.type === "JSXIdentifier" && current.name.name === "style" && child === current.value
    if (current.type === "Property" && !current.computed && child === current.value && current.parent.parent?.type === "JSXSpreadAttribute"
      && current.key.type === "Identifier" && current.key.name === "style") return true
  }
  return false
}
