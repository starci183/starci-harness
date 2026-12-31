import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../../shared/scope.ts"
import { defineFamilyRules, defineRule } from "../../lib/rule-contract.ts"
import { leavesFragments } from "../../lib/leaves-fragments.ts"
/**
 * The Tabs laws: where the pill stands, and how many
 * underline layers a page stacks.
 *
 * `tabs-switch-zone`. The pill (`Tabs appearance="primary"`) is a mode or period switch of one block. It stands as the `action` of the block's
 * `Section` (`<Section title action={<Tabs appearance="primary" label items selectedKey onSelect />} />`); a `<Tabs appearance="primary">` written in JSX
 * anywhere else (a page body, under the page tabs, a pane, a drawer) is a finding. One more place: a row-level mode choice
 * ("Tu dong | Hoi" on an agent's ability row) lives in the row's `control` slot, so a pill that is the value of a `control` (an object property named
 * `control` in a list row literal, or a JSX attribute `control={...}`) is allowed.
 *
 * `tabs-depth`. A page stacks at most two underline layers: the page tabs (`Page header.tabs`) and one region set. A `Tabs`
 * is nested in another when it stands in the panel the other selects: inside a conditional or `&&` whose test reads the
 * other's `selectedKey`, or, for page tabs, in the children of a `Page` whose `header` carries `tabs`. A drawer, dialog,
 * modal, popover or sheet starts its own surface and ends the climb. Every tab is one size, so a layer's size is not judged; only the count is.
 */

/** The element name of a JSX opening element (`Tabs`, or `Grammar.Tabs` as `Tabs`). */
const elementName = (opening: TSESTree.JSXOpeningElement): string | null => {
  const name = opening.name
  if (name.type === "JSXIdentifier") return name.name
  if (name.type === "JSXMemberExpression") return name.property.name
  return null
}

/** The attribute of an opening element by name, or undefined. */
const attributeOf = (opening: TSESTree.JSXOpeningElement, name: string): TSESTree.JSXAttribute | undefined =>
  opening.attributes.find((entry): entry is TSESTree.JSXAttribute => entry.type === "JSXAttribute" && entry.name.type === "JSXIdentifier" && entry.name.name === name)

/** The string literal an attribute passes (`kind="filter"` or `kind={"filter"}`), or null when it is absent or dynamic. */
const literalOf = (attribute: TSESTree.JSXAttribute | undefined): string | null => {
  if (attribute === undefined || attribute.value === null) return null
  const value = attribute.value.type === "JSXExpressionContainer" ? attribute.value.expression : attribute.value
  return value.type === "Literal" && typeof value.value === "string" ? value.value : null
}

/** Whether a `Tabs` element draws the pill. */
const isPill = (opening: TSESTree.JSXOpeningElement): boolean => literalOf(attributeOf(opening, "appearance")) === "primary"

/** Whether a node is an object property whose key is `control`. */
const isControlProperty = (node: TSESTree.Node): node is TSESTree.Property =>
  node.type === "Property" && !node.computed && ((node.key.type === "Identifier" && node.key.name === "control") || (node.key.type === "Literal" && node.key.value === "control"))

/** Whether a JSX attribute is the `action` of a `Section`. */
const isSectionAction = (node: TSESTree.JSXAttribute): boolean =>
  node.name.type === "JSXIdentifier" && node.name.name === "action" && node.parent.type === "JSXOpeningElement" && elementName(node.parent) === "Section"

/**
 * Whether the pill stands in a slot made for it: climbing through fragments, expression containers, conditionals and `&&`/`||`/`??` it reaches an
 * object property named `control`, a JSX attribute `control={...}` or the `action={...}` of a `Section`. A component or element that
 * merely wraps the pill is not the slot.
 */
const isPillSlot = (opening: TSESTree.JSXOpeningElement): boolean => {
  let child: TSESTree.Node = opening.parent ?? opening
  for (let node: TSESTree.Node | null | undefined = child.parent; node !== undefined && node !== null; child = node, node = node.parent) {
    if (node.type === "JSXFragment" || node.type === "JSXExpressionContainer") continue
    if (node.type === "ConditionalExpression" && child !== node.test) continue
    if (node.type === "LogicalExpression" && child === node.right) continue
    if (node.type === "JSXAttribute") return node.name.type === "JSXIdentifier" && (node.name.name === "control" || isSectionAction(node))
    return isControlProperty(node) && node.value === child
  }
  return false
}

/** No pill in JSX: the pill is the `action` of a `Section`, or the value of a row `control`. */
export const tabsSwitchZone: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "A pill (Tabs appearance=\"primary\") stands only as the `action` of a Section or as the value of a row `control`; written in JSX anywhere else it is a finding.",
      url: "packages/eslint-grammar/docs/tabs.md",
    },
    schema: [],
    messages: {
      pill: "A pill (`Tabs appearance=\"primary\"`) switches a mode or period of one block and stands as the `action` of that block's `Section`: `<Section title ... action={<Tabs appearance=\"primary\" label items selectedKey onSelect />} />`, two to four short options with no count and no href. A row-level mode choice is the one other place: the row's `control` (`items={[{ id, title, control: <Tabs appearance=\"primary\" ... /> }]}`). Written here it stands loose in the page. Views of a page are page tabs (`Page header.tabs`); views or filters inside a region are underline `Tabs`.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    return {
      JSXOpeningElement(opening) {
        if (elementName(opening) !== "Tabs" || !isPill(opening) || isPillSlot(opening)) return
        context.report({ node: opening, messageId: "pill" })
      },
    }
  },
})

/** A boundary that starts its own surface: the page tabs above it are not its parent layer. */
const SURFACE_BOUNDARIES: ReadonlySet<string> = new Set(["Drawer", "Dialog", "Modal", "Popover", "Sheet"])

type Underline = {
  readonly opening: TSESTree.JSXOpeningElement
  /** The source text of its `selectedKey`, or null. */
  readonly key: string | null
}

/** Whether a source text reads a name as a whole word or member chain (`view` in `view === "a"`, not in `preview`). */
const reads = (text: string, name: string): boolean => {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  return new RegExp(`(?<![\\w$.])${escaped}(?![\\w$])`).test(text)
}

/** Whether a `Page` element's `header` passes an object literal that carries `tabs`. */
const pageHasHeaderTabs = (page: TSESTree.JSXElement): boolean => {
  const header = attributeOf(page.openingElement, "header")
  const value = header?.value?.type === "JSXExpressionContainer" ? header.value.expression : null
  return value?.type === "ObjectExpression" && value.properties.some((property) => property.type === "Property" && property.key.type === "Identifier" && property.key.name === "tabs")
}

/** At most two underline layers. */
export const tabsDepth: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "A page stacks at most two underline Tabs layers (page tabs and one region set).",
      url: "packages/eslint-grammar/docs/tabs.md",
    },
    schema: [],
    messages: {
      depth: "This underline `Tabs` is layer {{layers}} ({{chain}}). A page stacks at most two underline layers: the page tabs (`Page header.tabs`) and one region set inside a tab's panel. Fold the third level into a pill in a `Section action`, a `Section filter` row, a list, or a drawer.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    const underlines: Underline[] = []
    return {
      JSXOpeningElement(opening) {
        if (elementName(opening) !== "Tabs" || isPill(opening)) return
        const key = attributeOf(opening, "selectedKey")
        const expression = key?.value?.type === "JSXExpressionContainer" ? key.value.expression : null
        const readable = expression !== null && expression.type !== "JSXEmptyExpression" && expression.type !== "Literal"
        underlines.push({ opening, key: readable ? context.sourceCode.getText(expression) : null })
      },
      "Program:exit"() {
        for (const current of underlines) {
          const owners = new Set<Underline>()
          let pageTabs = false
          let child: TSESTree.Node = current.opening
          for (let node: TSESTree.Node | null | undefined = child.parent; node !== undefined && node !== null; child = node, node = node.parent) {
            if (node.type === "JSXElement") {
              const name = elementName(node.openingElement)
              if (name !== null && SURFACE_BOUNDARIES.has(name)) break
              if (name === "Page" && node.children.includes(child as TSESTree.JSXChild) && pageHasHeaderTabs(node)) pageTabs = true
              continue
            }
            let test: TSESTree.Node | null = null
            if (node.type === "ConditionalExpression" && child !== node.test) test = node.test
            else if (node.type === "LogicalExpression" && node.operator === "&&" && child === node.right) test = node.left
            else if (node.type === "SwitchCase" && node.parent.type === "SwitchStatement" && node.consequent.includes(child as TSESTree.Statement)) test = node.parent.discriminant
            if (test === null) continue
            const text = context.sourceCode.getText(test)
            for (const other of underlines) if (other !== current && other.key !== null && reads(text, other.key)) owners.add(other)
          }
          const layers = owners.size + 1 + (pageTabs ? 1 : 0)
          if (layers < 2) continue
          const chain = `${pageTabs ? "page tabs, " : ""}${owners.size > 0 ? `${String(owners.size)} enclosing set${owners.size > 1 ? "s" : ""}, ` : ""}this set`
          if (layers > 2) context.report({ node: current.opening, messageId: "depth", data: { layers: String(layers), chain } })
        }
      },
    }
  },
})

/** The page body and the panes: underline Tabs written in their children sit in the body, not in the header band. */
const WELL_HOSTS: ReadonlySet<string> = new Set(["Page", "Pane", "PaneSection"])

/** Whether a JSX attribute is the `filter` row of a `Section` (a list's or a region's alike). */
const isSectionFilter = (node: TSESTree.JSXAttribute): boolean =>
  node.name.type === "JSXIdentifier" && node.name.name === "filter" && node.parent.type === "JSXOpeningElement" && elementName(node.parent) === "Section"

/** The children that render: whitespace and JSX comments are left out. */
const drawnIn = (host: TSESTree.JSXElement): readonly TSESTree.JSXChild[] =>
  host.children.filter((each) => (each.type === "JSXText" ? each.value.trim() !== "" : each.type !== "JSXExpressionContainer" || each.expression.type !== "JSXEmptyExpression"))

/** Whether the `Tabs` are a pane's own views: in a `PaneSection`, the element directly after its `PaneHeader`, `kind="views"` or none. */
const isPaneViews = (opening: TSESTree.JSXOpeningElement, host: TSESTree.JSXElement, child: TSESTree.Node): boolean => {
  if (elementName(host.openingElement) !== "PaneSection") return false
  const kind = attributeOf(opening, "kind")
  if (kind !== undefined && literalOf(kind) !== "views") return false
  const drawn = drawnIn(host)
  const before = drawn[drawn.indexOf(child as TSESTree.JSXChild) - 1]
  return before?.type === "JSXElement" && elementName(before.openingElement) === "PaneHeader"
}

/**
 * The second tab layer stands in the white header band (TABS-IN-WELL): `Page header={{ tabs, subTabs }}`, on its own
 * full-width separator, flush with the band's left inset. An underline `Tabs` written as a child of a `Page`, `Pane` or `PaneSection`
 * stands loose in the page body or in a pane body, so it is a finding (the first element of a `Page` is the page's own tab bar: `header.tabs`), unless it narrows a list or a region from the header row of its own: a
 * `Tabs kind="filter"` in a `Section`'s `filter` row, or is the views of a pane, directly after its `PaneHeader`. A drawer, dialog, modal, popover or sheet starts its own surface.
 */
export const tabsInWell: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "An underline Tabs stands in the header band (Page header.subTabs) or, kind=\"filter\", a Section's filter row or, the views of a pane, directly after its PaneHeader; never loose in the page body or a pane body.",
      url: "packages/grammar/contract/role/tabs.yaml",
    },
    schema: [],
    messages: {
      well: "This underline `Tabs` stands in the body of a `{{host}}`, loose in the page body or in a pane. The second tab layer sits in the header band under the page tabs: `Page header` with `subTabs`, on its own full-width separator and flush with the band left inset. Move it to `header.subTabs`, or, to narrow a list or a region, pass it as `Tabs kind=\"filter\"` in the `filter` row of its `Section`. The views of one pane stand directly after its `PaneHeader`, in the same `PaneSection`.",
      page: "This `Tabs` is the page's tab bar, drawn under the header band and not on it. Pass it as `header.tabs` of `Page`: `{ label, items, selectedKey, onSelect }`, or link tabs whose items carry an `href` each; a second layer is `header.subTabs`.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    return {
      JSXOpeningElement(opening) {
        if (elementName(opening) !== "Tabs" || isPill(opening)) return
        const isFilter = literalOf(attributeOf(opening, "kind")) === "filter"
        let child: TSESTree.Node = opening.parent ?? opening
        for (let node: TSESTree.Node | null | undefined = child.parent; node !== undefined && node !== null; child = node, node = node.parent) {
          if (node.type === "JSXAttribute" && isFilter && isSectionFilter(node)) return
          if (node.type !== "JSXElement") continue
          const name = elementName(node.openingElement)
          if (name === null) continue
          if (SURFACE_BOUNDARIES.has(name)) return
          if (WELL_HOSTS.has(name) && node.children.includes(child as TSESTree.JSXChild)) {
            if (name === "Page" && !isFilter && drawnIn(node)[0] === opening.parent) context.report({ node: opening, messageId: "page" })
            else if (!isPaneViews(opening, node, child)) context.report({ node: opening, messageId: "well", data: { host: name } })
            return
          }
        }
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "tabs-switch-zone": tabsSwitchZone,
  "tabs-depth": tabsDepth,
  "tabs-in-well": tabsInWell,
})

defineFamilyRules(rules, "packages/eslint-grammar/docs/tabs.md")

