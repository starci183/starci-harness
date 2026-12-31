import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../../shared/scope.ts"
import { defineRule } from "../../lib/rule-contract.ts"
import type { Node } from "../../lib/types.ts"
import { leavesFragments } from "../../lib/leaves-fragments.ts"
/**
 * The pane law (HFS `fe-pane-grid`, `FE_PANE_GRID_FRAME`): a `PaneGrid` stands in a `Page chrome="panes"` or in a `Pane`. What a `PaneGrid` holds and what
 * `Page chrome="panes"` holds, the Grammar throws itself (`PANE_GRID_CHILD_NOT_PANE`, `PAGE_PANES_CHILD_NOT_PANE_GRID`).
 *
 * A grid inside a card or a viewport-fill wrapper re-decides the frame and the bottom edge that `Page chrome="panes"` owns.
 *
 * THE EXEMPTION. Code inside a Grammar `Fragment` region is the app's own and the law does not report it.
 *
 * WHERE IT APPLIES. Product source (`isProductSource`).
 */

/** The bounded surfaces a pane grid is not drawn in. */
const SURFACES = new Set(["SurfaceCard"])

/** The element name of a JSX name: `Pane`, or `G.Pane` as `Pane`. */
const nameOf = (name: TSESTree.JSXTagNameExpression): string | null => {
  if (name.type === "JSXIdentifier") return name.name
  if (name.type === "JSXMemberExpression") return name.property.name
  return null
}

/** The literal text of a `chrome` attribute, or null when it is computed or absent. */
const chromeOf = (element: TSESTree.JSXElement): { readonly known: boolean; readonly text: string | null } => {
  const attributes = element.openingElement.attributes
  if (attributes.some((entry) => entry.type === "JSXSpreadAttribute")) return { known: false, text: null }
  const attribute = attributes.find((entry): entry is TSESTree.JSXAttribute => entry.type === "JSXAttribute" && entry.name.type === "JSXIdentifier" && entry.name.name === "chrome")
  if (attribute === undefined) return { known: true, text: null }
  const value = attribute.value
  const node = value?.type === "JSXExpressionContainer" ? value.expression : value
  if (node?.type === "Literal" && typeof node.value === "string") return { known: true, text: node.value }
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0 && node.quasis.length === 1) return { known: true, text: node.quasis[0]?.value.cooked ?? "" }
  return { known: false, text: null }
}

/** Where a `PaneGrid` stands wrongly, or null when it stands in a pane, in the panes page, or where this file cannot tell. */
const wrongFrame = (grid: TSESTree.JSXElement): string | null => {
  const frames: TSESTree.JSXElement[] = []
  for (let current: Node | null | undefined = grid.parent; current !== undefined && current !== null; current = current.parent) {
    if (current.type !== "JSXElement") continue
    const name = nameOf(current.openingElement.name)
    if (name === "Pane" || name === "Page" || (name !== null && SURFACES.has(name))) frames.push(current)
  }
  const frame = frames[0]
  if (frame === undefined) return null
  const name = nameOf(frame.openingElement.name)
  if (name === "Pane") return null
  if (name === "Page") {
    const chrome = chromeOf(frame)
    if (!chrome.known) return null
    if (chrome.text === "panes") return null
    return chrome.text === null ? "a `Page` without `chrome=\"panes\"`" : `a \`Page chrome="${chrome.text}"\``
  }
  return `a \`${name ?? "frame"}\``
}

/** A `PaneGrid` stands in `Page chrome="panes"` or in a `Pane`. */
export const paneGridPage: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`fe-pane-grid`: a PaneGrid is the body of Page chrome=\"panes\" or stands inside a Pane, never in a card or another page chrome." },
    schema: [],
    messages: {
      frame:
        "This `PaneGrid` is drawn in {{where}}. A grid is the whole body of a page that is panes, so `<Page chrome=\"panes\">` attaches it flush under the header, full width and to the viewport bottom, with no card, radius or gap; inside a pane it nests as the pane's one child. Make it the child of `Page chrome=\"panes\"` (or of a `Pane`) and drop the wrapper.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    return {
      JSXElement(node) {
        if (nameOf(node.openingElement.name) !== "PaneGrid") return
        const where = wrongFrame(node)
        if (where !== null) context.report({ node: node.openingElement, messageId: "frame", data: { where } })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "pane-grid-page": paneGridPage,
})
