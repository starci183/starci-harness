import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../../shared/scope.ts"
import { defineFamilyRules, defineRule } from "../../lib/rule-contract.ts"
import { leavesFragments } from "../../lib/leaves-fragments.ts"
/**
 * The rules that hold the page frame laws: Grammar's `Page` is the one owner of a route page's header band, its inset
 * and its rhythm.
 *
 * - `fe-page-tabs-outside-header` (`FE_PAGE_TABS_OUTSIDE_HEADER`): page tabs are the header's tabs. A `Tabs` that is the first element child of a
 *   `Page` (the top of the body, right under the band) is a page tab bar drawn outside the band: it misses the separator
 *   it stands on and takes the body's inset and gap.
 * - `fe-route-page-outside-page` (`FE_ROUTE_PAGE_OUTSIDE_PAGE`): a route draws exactly one `Page` and nothing beside it. The page owner
 *   (`fe.feature`, kind `pages`) draws it itself, through its pure half (`./component`), or through the one connected
 *   block it renders as its root, where client data builds the header a server owner cannot build. A route segment
 *   `layout` whose owner (`fe.feature`, kind `layouts`) draws, in the same ways, a `Page` whose `header` carries `tabs` is
 *   the one `Page` of every route under it: those page owners draw body content only, so a `Page` they draw is a second
 *   one, and they need none. A `Page` (or a block that draws one) with an element sibling, or a `Page` inside another, is the
 *   finding. A page
 *   owner file that draws JSX but no `Page` in one of those ways has no page frame at all, unless a segment layout frames
 *   every route that mounts it, or every such route lies under the auth route group `(auth)` with its own layout: that
 *   layout draws the auth frame, the page frame of its sign-in, sign-up, password and callback pages.
 *
 * WHAT IT READS. Element names (`Page`, or `Grammar.Page` as `Page`), the element children of one JSX parent, and the
 * names a file imports from a relative module; whitespace text and JSX comments are not children. For `fe-route-page-outside-page` it also reads,
 * one level deep, the source of each app block (`fe.components`, kind `blocks`) the owner draws with that block's pure
 * half, the app's route `page` files that import the owner, and the route `layout` files of the segments above them with
 * the layout owners they render (the same one level). A page owner that draws no JSX (its body only calls
 * `redirect()` or `notFound()`, or returns null) draws no UI and is not judged, nor is a layout owner for a missing
 * `Page`. A `Tabs` lower in the body, a `Page` wrapped alone in a provider, and files outside a page or layout owner (for
 * `fe-route-page-outside-page`) are not judged. The segment boundary owners of contexts/code/fe.md (`*ErrorPage`, `*LoadingPage`, `*NotFoundPage`) are not judged for a missing `Page`:
 * an app-level boundary stands in for whichever page failed or waits and draws its notice.
 */

/** The element name of a JSX child (`Tabs`, or `Grammar.Tabs` as `Tabs`), or null for text and expressions. */
const elementName = (child: TSESTree.JSXChild | TSESTree.Node | null | undefined): string | null => {
  if (child?.type !== "JSXElement") return null
  const name = child.openingElement.name
  if (name.type === "JSXIdentifier") return name.name
  if (name.type === "JSXMemberExpression") return name.property.name
  return null
}

/** The children that render: whitespace-only text and `{/* comments *\/}` are left out. */
const renderedChildren = (children: readonly TSESTree.JSXChild[]): TSESTree.JSXChild[] =>
  children.filter((child) => {
    if (child.type === "JSXText") return child.value.trim() !== ""
    if (child.type === "JSXExpressionContainer") return child.expression.type !== "JSXEmptyExpression"
    return true
  })

/** The `Tabs` element drawn as page tabs at the top of a `Page` body, outside the header band, or null. */
export const tabsOutsideHeader = (parent: TSESTree.JSXElement | TSESTree.JSXFragment): TSESTree.JSXElement | null => {
  const children = renderedChildren(parent.children)
  const first = children[0]
  if (elementName(parent) === "Page" && elementName(first) === "Tabs") return first as TSESTree.JSXElement
  return null
}

/** Page tabs are the header's `tabs`, never a `Tabs` at the top of the body. */
export const pageTabsInHeader: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`fe-page-tabs-outside-header`: page tabs are Page header.tabs, never a Tabs at the top of the body." },
    schema: [],
    messages: {
      outside:
        "This `Tabs` is the page's tab bar drawn under the header band instead of on it: it misses the separator the page tabs stand on and takes the body's inset. Pass it as `header.tabs` of `Page`: `{ label, items, selectedKey, onSelect }`, or link tabs whose items carry an `href` each.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    const judge = (parent: TSESTree.JSXElement | TSESTree.JSXFragment): void => {
      const tabs = tabsOutsideHeader(parent)
      if (tabs !== null) context.report({ node: tabs, messageId: "outside" })
    }
    return {
      JSXElement(element) { judge(element) },
      JSXFragment(fragment) { judge(fragment) },
    }
  },
})

const tabsRules: Record<string, Rule.RuleModule> = { "page-tabs-in-header": pageTabsInHeader }
const rootRules: Record<string, Rule.RuleModule> = { }

defineFamilyRules(tabsRules, "packages/hfs/catalog/rule/fe-ui/fe-page-tabs-outside-header.yaml")
defineFamilyRules(rootRules, "packages/hfs/catalog/rule/fe-ui/fe-route-page-outside-page.yaml")

/** The rules these laws contribute to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({ ...tabsRules, ...rootRules })

