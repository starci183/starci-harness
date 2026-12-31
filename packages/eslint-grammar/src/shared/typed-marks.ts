/** The arrows and marks an app never types (`no-typed-arrow`), and which strings of a file are drawn for a reader. */
import type { TSESTree } from "@typescript-eslint/utils"

/**
 * The Unicode Arrows block U+2190-U+21FF, the dingbat check and cross marks U+2713-U+2718 (✓ ✔ ✕ ✖ ✗ ✘), the dingbat arrows U+2794-U+27BF, the long
 * arrows U+27F0-U+27FF, the pointing quote marks `›` and `»`, and the ASCII `->`.
 */
export const TYPED_ARROW = /[\u2190-\u21FF\u2713-\u2718\u2794-\u27BF\u27F0-\u27FF\u203A\u00BB]|->/u

/** JSX attributes whose string value is never rendered text: a class, a URL, an id, a key, a role, a data or style hook, a handler. */
export const NOT_TEXT_ATTRIBUTE = /^(?:className|class|href|src|srcSet|id|key|htmlFor|role|type|name|value|style|target|rel|data-.*|on[A-Z].*)$/u

/** The literal text a child states: JSX text, a string, a template without expressions, and the branches of a conditional. */
export function* literalTexts(node: TSESTree.Node | null | undefined): Generator<{ readonly node: TSESTree.Node; readonly text: string }> {
  if (!node) return
  switch (node.type) {
    case "JSXText":
      yield { node, text: node.value }
      return
    case "JSXExpressionContainer":
      yield* literalTexts(node.expression)
      return
    case "Literal":
      if (typeof node.value === "string") yield { node, text: node.value }
      return
    case "TemplateLiteral":
      for (const quasi of node.quasis) yield { node: quasi, text: quasi.value.cooked ?? "" }
      return
    case "ConditionalExpression":
      yield* literalTexts(node.consequent)
      yield* literalTexts(node.alternate)
      return
    case "LogicalExpression":
      yield* literalTexts(node.right)
      return
    default:
  }
}

/** Whether a string node is drawn for a reader: a child of an element, or the value of a text attribute (through the branches `literalTexts` follows). */
export const isRenderedText = (node: TSESTree.Node): boolean => {
  if (node.type === "JSXText") return true
  let child: TSESTree.Node = node
  for (let parent: TSESTree.Node | undefined = node.parent; parent; child = parent, parent = parent.parent) {
    if (parent.type === "TemplateLiteral" || parent.type === "ConditionalExpression" && parent.test !== child || parent.type === "LogicalExpression" && parent.right === child) continue
    if (parent.type === "JSXExpressionContainer") {
      const holder = parent.parent
      return holder.type === "JSXElement" || holder.type === "JSXFragment" || (holder.type === "JSXAttribute" && holder.name.type === "JSXIdentifier" && !NOT_TEXT_ATTRIBUTE.test(holder.name.name))
    }
    return parent.type === "JSXAttribute" && parent.name.type === "JSXIdentifier" && !NOT_TEXT_ATTRIBUTE.test(parent.name.name)
  }
  return false
}
