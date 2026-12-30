import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { inSlot, isProductSource, kindOfFile } from "../shared/scope.ts"
import { PURE_HALF, blockDrawsPage, mountedOnlyUnderAuthGroup, segmentFrame } from "../lib/page-frame.ts"
import type { SegmentFrame } from "../lib/page-frame.ts"
import { defineFamilyRules, defineRule } from "../lib/rule-contract.ts"
import type { ReaderContext } from "../lib/types.ts"
import { leavesFragments } from "../lib/leaves-fragments.ts"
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
 * `fe-route-page-outside-page`) are not judged. The segment boundary owners of contexts/code/fe/boundaries/boundary-files.yaml (`*ErrorPage`, `*LoadingPage`, `*NotFoundPage`) are not judged for a missing `Page`:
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

/** The owner kind a file belongs to: a page owner or a layout owner (`fe.feature`, kind `pages` or `layouts`), or null. */
const ownerKind = (context: ReaderContext): "pages" | "layouts" | null => {
  if (!inSlot(context, "fe.feature")) return null
  const kind = kindOfFile(context)
  return kind === "pages" || kind === "layouts" ? kind : null
}

/** The segment boundary owners of contexts/code/fe/boundaries/boundary-files.yaml: an error, loading or not-found page, which may draw a notice. */
const BOUNDARY_OWNER = /\/features\/pages\/[^/]*(?:ErrorPage|LoadingPage|NotFoundPage)\//

/** True when the file is a boundary owner's, judged by its owner folder. */
const isBoundaryOwner = (context: ReaderContext): boolean => BOUNDARY_OWNER.test(context.filename.replaceAll("\\", "/"))

/** An import of the app's own source (`@/...` or a relative path), where its blocks come from. */
const APP_SOURCE = /^(?:@\/|\.\.?\/)/

/** The nearest JSX element that encloses a node, or null. */
const enclosingElement = (node: TSESTree.Node): TSESTree.JSXElement | null => {
  for (let parent = node.parent; parent; parent = parent.parent) if (parent.type === "JSXElement") return parent
  return null
}

/**
 * A route draws exactly one `Page` and nothing beside it: the page owner draws it, its pure half does, or the one connected
 * block it renders as its root does.
 */
export const routePageIsOnePage: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`fe-route-page-outside-page`: a route draws one Page (in its page owner, its pure half or its one root block, or in the layout of its tabbed segment) with nothing beside it, and never no Page at all." },
    schema: [],
    messages: {
      sibling:
        "This `{{name}}` draws the route's `Page` and has a sibling: a route page is one `Page`, and whatever sits beside it escapes the header band, the measure and the rhythm `Page` owns. Move the sibling into the `Page` body (as the block's children when a block draws the `Page`), or into `header` when it heads the page.",
      twice:
        "This `{{name}}` draws a second `Page` inside the route's `Page`{{framer}}: a route page is exactly one `Page`, so the band, the measure and the rhythm would be decided twice. Draw its content as the body of the one `Page`.",
      missing:
        "This page owner draws no `Page`: a route page is one Grammar `Page`, which owns the header band, the measure and the rhythm, so without it the page has no heading band and its body sits on no inset. Wrap what it draws in a `Page` whose `header.title` is the page heading (never a `Heading` of its own), draw it through the owner's pure half in `./component`, or render as the root the one connected block that draws the `Page` from client data.",
    },
  },
  create(context) {
    const kind = isProductSource(context) ? ownerKind(context) : null
    if (kind === null) return {}
    // A layout owner may draw no Page (a pure frame); a boundary owner draws its notice.
    const judgeMissing = kind === "pages" && !isBoundaryOwner(context)
    let segment: SegmentFrame | null = null
    /** The segment layout above the page owner's routes, read once and only when a finding needs it. */
    const framedBy = (): SegmentFrame => {
      segment ??= kind === "pages" ? segmentFrame(context) : { some: false, every: false, layout: null }
      return segment
    }
    const pureHalf = new Set<string>()
    const appImports = new Set<string>()
    const frames = new Set<TSESTree.JSXElement>()
    let first: TSESTree.JSXElement | null = null
    let drawsPage = false
    /** True when the element draws the route's `Page`: a `Page`, or an app block whose source draws one. */
    const drawsFrame = (element: TSESTree.JSXElement, name: string | null): boolean => {
      if (name === "Page") return true
      const opening = element.openingElement.name
      return opening.type === "JSXIdentifier" && appImports.has(opening.name) && blockDrawsPage(context, element.openingElement)
    }
    return {
      ImportDeclaration(declaration) {
        const source = String(declaration.source.value)
        const into = PURE_HALF.test(source) ? pureHalf : APP_SOURCE.test(source) ? appImports : null
        if (into === null || declaration.importKind === "type") return
        for (const specifier of declaration.specifiers) into.add(specifier.local.name)
      },
      JSXElement(element) {
        first ??= element
        const name = elementName(element)
        const opening = element.openingElement.name
        if (opening.type === "JSXIdentifier" && pureHalf.has(opening.name)) drawsPage = true
        if (!drawsFrame(element, name)) return
        drawsPage = true
        frames.add(element)
        const label = name ?? "Page"
        const framer = framedBy()
        if (framer.some) {
          const layout = framer.layout ?? "layout"
          context.report({ node: element, messageId: "twice", data: { name: label, framer: ` (the segment layout \`${layout}\` draws it; a page under it draws its body only)` } })
          return
        }
        for (let outer = enclosingElement(element); outer; outer = enclosingElement(outer)) {
          if (!frames.has(outer)) continue
          context.report({ node: element, messageId: "twice", data: { name: label, framer: "" } })
          return
        }
        const parent = element.parent
        if (parent.type !== "JSXElement" && parent.type !== "JSXFragment") return
        if (renderedChildren(parent.children).length > 1) context.report({ node: element, messageId: "sibling", data: { name: label } })
      },
      "Program:exit"() {
        if (!judgeMissing || first === null || drawsPage || framedBy().every) return
        if (!mountedOnlyUnderAuthGroup(context)) context.report({ node: first, messageId: "missing" })
      },
    }
  },
})

const tabsRules: Record<string, Rule.RuleModule> = { "page-tabs-in-header": pageTabsInHeader }
const rootRules: Record<string, Rule.RuleModule> = { "route-page-is-one-page": routePageIsOnePage }

defineFamilyRules(tabsRules, "contexts/hfs/rule/fe-ui/fe-page-tabs-outside-header.yaml")
defineFamilyRules(rootRules, "contexts/hfs/rule/fe-ui/fe-route-page-outside-page.yaml")

/** The rules these laws contribute to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({ ...tabsRules, ...rootRules })

/** Every rule of these laws is an error. */
export const recommended: Record<string, "error"> = Object.fromEntries(Object.keys(rules).map((name): [string, "error"] => [`starci-grammar/${name}`, "error"]))
