import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../../shared/scope.ts"
import { defineFamilyRules, defineRule } from "../../lib/rule-contract.ts"
import { leavesFragments } from "../../lib/leaves-fragments.ts"
/**
 * The rule that holds the page frame law: Grammar's `Page` is the one owner of a route page's header band, its inset
 * and its rhythm.
 *
 * - `fe-page-tabs-outside-header` (`FE_PAGE_TABS_OUTSIDE_HEADER`): page tabs are the header's tabs. A `Tabs` that is the first element child of a
 *   `Page` (the top of the body, right under the band) is a page tab bar drawn outside the band: it misses the separator
 *   it stands on and takes the body's inset and gap.
 *
 * WHAT IT READS. Element names (`Page`, or `Grammar.Page` as `Page`) and the element children of one JSX parent; whitespace text and JSX
 * comments are not children. A `Tabs` lower in the body is not judged.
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

defineFamilyRules(tabsRules, "packages/hfs/catalog/rule/fe-ui/fe-page-tabs-outside-header.yaml")

/** The rules these laws contribute to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments(tabsRules)

