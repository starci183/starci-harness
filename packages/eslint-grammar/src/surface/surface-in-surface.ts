import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../shared/scope.ts"
import { elementNameOf, grammarName, nameOf, renderedChildren, stringProp } from "../lib/grammar-jsx.ts"
import { defineFamilyRules, defineRule } from "../lib/rule-contract.ts"
import type { Context } from "../lib/types.ts"
import { leavesFragments } from "../lib/leaves-fragments.ts"
/**
 * The row list law (SURFACE-IN-SURFACE; LIST-ONE-LOOK): rows divided by lines that stand
 * inside a surface are the Grammar list, `Section kind="list"`, the same flat rows divided by hairlines wherever it stands (a card
 * body, a drawer, a dialog, a pane band or a rail). The bare form an app can still reach is a hand-made row list.
 *
 * WHAT IT READS. A `Stack` (Grammar), `ul`, `ol` or `div` whose rendered children (looked through fragments,
 * `cond && <x/>` and `.map`) include a Grammar `Divider` between other children, inside a `SurfaceCard`, `Drawer`,
 * `Dialog`, `PaneSection`, or the `rail` of a `Grid kind="main-rail"`. Only the list element is reported.
 *
 * WHAT IT LEAVES ALONE. A card inside a card is `no-raised-surface-in-surface` (`fe-raised-surface-in-surface`) and a `Divider` directly in a
 * `body` SurfaceCard is `surface-card-kind` (`fe-surface-card-kind`); neither is read again here. A list outside a surface, a
 * Divider that separates nothing (the only child), and a list in an overlay `trigger` are not judged.
 *
 * WHERE IT APPLIES. Product source (`isProductSource`).
 */

/** The surfaces a hand-made row list does not stand in bare. */
const HOSTS = new Set(["SurfaceCard", "Drawer", "Dialog", "PaneSection"])
/** The plain elements a hand-made list is written with. */
const PLAIN_LISTS = new Set(["ul", "ol", "div"])

/** True when the element is a row list candidate: a Grammar `Stack`, or a plain `ul`, `ol` or `div`. */
const isListElement = (context: Context, element: TSESTree.JSXElement): boolean => {
  const opening = element.openingElement
  if (opening.name.type === "JSXIdentifier" && PLAIN_LISTS.has(opening.name.name)) return true
  return grammarName(context, opening) === "Stack"
}

/** True when the list's children are divided by a Grammar `Divider`. */
const dividedByDividers = (context: Context, element: TSESTree.JSXElement): boolean => {
  const children = renderedChildren(element.children)
  const dividers = children.filter((child) => child.type === "JSXElement" && elementNameOf(child) === "Divider" && grammarName(context, child.openingElement) === "Divider")
  return dividers.length > 0 && children.length > dividers.length
}

/** The surface that encloses a node in the same file, or null. Attributes are not content except a main-rail grid's `rail`. */
const enclosingSurface = (context: Context, node: TSESTree.Node): string | null => {
  for (let current: TSESTree.Node | undefined = node.parent; current; current = current.parent) {
    if (current.type === "JSXAttribute") {
      const opening = current.parent
      const isRail = current.name.type === "JSXIdentifier" && current.name.name === "rail" && grammarName(context, opening) === "Grid" && stringProp(opening, "kind") === "main-rail"
      return isRail ? "the rail of a `Grid kind=\"main-rail\"`" : null
    }
    if (current.type !== "JSXElement") continue
    const name = grammarName(context, current.openingElement)
    if (name !== null && HOSTS.has(name)) return `a \`${name}\``
  }
  return null
}

/** Rows divided by lines inside a surface are the Grammar's list, never a hand-made one. */
export const surfaceInSurface: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "SURFACE-IN-SURFACE: a row list divided by Dividers inside a card, drawer, dialog, pane band or rail is a Section kind=list." },
    schema: [],
    messages: {
      handMade:
        "This `{{element}}` is a hand-made row list inside {{host}}: its rows are divided by `Divider` elements by hand. Use `<Section kind=\"list\">` with `ListRow` rows: the Grammar draws one list wherever it stands, flat rows divided by hairlines and aligned with the title (a card around a lone list is refused by `card-is-object`).",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    return {
      JSXElement(element) {
        if (!isListElement(context, element) || !dividedByDividers(context, element)) return
        const host = enclosingSurface(context, element)
        if (host === null) return
        context.report({ node: element.openingElement, messageId: "handMade", data: { element: nameOf(element.openingElement.name) ?? "list", host } })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "surface-in-surface": surfaceInSurface,
})

defineFamilyRules(rules, "packages/grammar/contract/role/list.yaml")

/** Every rule of this law is an error. */
export const recommended: Record<string, "error"> = Object.fromEntries(Object.keys(rules).map((name): [string, "error"] => [`starci-grammar/${name}`, "error"]))
