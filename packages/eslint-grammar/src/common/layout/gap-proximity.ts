import type { Rule } from "eslint"
import { GAP_ROLES, SPACING_PX } from "../../shared/grammar-scale.generated.ts"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../../shared/scope.ts"
import { FORM_CONTROLS, attributeOf, elementNameOf, grammarName, isFragmentElement, renderedChildren, stringProp } from "../../lib/grammar-jsx.ts"
import { defineRule } from "../../lib/rule-contract.ts"
import type { Context, Node } from "../../lib/types.ts"
import { leavesFragments } from "../../lib/leaves-fragments.ts"
/**
 * The proximity law (GAP-PROXIMITY): inside any container, its children stand at least ONE step
 * closer than the container stands to its siblings. The gap roles rise strictly: identity 4 < inline 8 < row 16 <
 * section 32 < region 48. A layout element whose role is the same as, or wider than, its parent's makes the child's
 * parts read as far apart as the parent's siblings, so the grouping disappears.
 *
 * WHAT IT READS. A Grammar layout element (imported from `@starci/grammar`) nested DIRECTLY in another: through plain
 * fragments, `{cond ? <x/> : null}`, `{cond && <x/>}` and `{items.map(() => <x/>)}`, never through another element.
 * Roles: `Stack` and `Cluster` are their `gap` literal (a non-literal gap has no role and is skipped); `PaneSection` is
 * its `gap`, default `inline`; `Section` is `row` (its head, filter and body stand 16 apart); `Grid` by kind (`cards` row, for
 * the card gap is 16 or wider, and inline with `gap="inline"`; `week`, `week-summary` inline; `sections`, `pair`, `featured` section; `form` row; `main-rail` region); `Form` and
 * `Fieldset` are row (their fields stand 16 apart), and a `Form` that holds a `Fieldset` or a `Section` is section (its groups stand 32 apart).
 *
 * WHAT IT LEAVES ALONE.
 * - A `SurfaceCard`, `Drawer`, `Dialog`, `AlertDialog` or `Popover` is a reset: a surface is its own edge, so what
 *   stands inside it is not compared with anything outside it.
 * - A `Stack gap="row"` or a `Grid kind="form"` directly in a `Form`, a `Fieldset` or a row stack of fields: it repeats the form's own step, so every field and the button
 *   after them stand 16 apart.
 * - A `Form` or `Fieldset` directly in a `Section`: a form on a page. A Section's 16 is its head to its body, not a gap between the things
 *   in the body, so the fields' 16 reads against the sections around it, and the heading still stands nearer its first field than a field to
 *   the next.
 * - `Grid kind="main-rail"`: nothing in it is compared with it, and it is not compared with a region parent. It fixes
 *   its own role and region is the top of the scale, so there is nothing to step down to.
 * - `Grid kind="pair"`, `"sections"` or `"featured"` directly in a `PaneSection gap="section"`: its portions are sections of the pane that
 *   stand side by side, so they stand as far apart as the pane's other sections, and a PaneSection takes no wider gap.
 * - What stands in a `Cluster justify="between"`: its two ends are parted by the free room, and its gap is only the least of it.
 * - The body of a titled `Stack gap="inline"`: a `Heading` or a label `Text`, then one row or section layout. The 8 is title to body,
 *   not a gap between siblings, so the fields (16) or the groups (32) of the body read as one thing under their title.
 * - A `Grid kind="cards"` with the card gap in another layout: each of its cards is a surface with an edge of its own.
 * - A `Section` of `items` with no head (`ariaLabel` alone): one list, with no distance of its own.
 * - The props of a Grid (`main`, `rail`, `featured`...) are not children.
 *
 * Region is the top of the scale: any other region child in a region parent is still reported (the app steps it down).
 *
 * THE FIELDS OF A FORM stand 16 apart. A `Stack` with two fields or more and a wider gap is refused wherever it stands, in a Dialog too;
 * one that also holds a `Section` or a `Fieldset` spaces groups, and may be section.
 *
 * WHAT IT ADVISES. Only a gap the component takes (`GAPS`), of the child or of the parent; where neither has one that fits, not to nest.
 *
 * WHERE IT APPLIES. Product source (`isProductSource`).
 */

/** The gap roles, narrowest first. */
const ROLES = ["identity", "inline", "row", "section", "region"] as const
type RoleName = (typeof ROLES)[number]
const PIXELS: Readonly<Record<RoleName, number>> = Object.fromEntries(ROLES.map((role) => [role, SPACING_PX[GAP_ROLES[role]]])) as Record<RoleName, number>

/** The layout elements whose gap is a role. */
const LAYOUTS = new Set(["Stack", "Cluster", "PaneSection", "Section", "Grid", "Form", "Fieldset"])
/** The elements that are a surface of their own: nothing inside is compared with anything outside. */
const RESETS = new Set(["SurfaceCard", "Drawer", "Dialog", "AlertDialog", "Popover"])
/** What a field stack holds. */
const FIELD_CHILDREN: ReadonlySet<string> = new Set([...FORM_CONTROLS, "Field"])

/** The groups of a form. */
const FORM_GROUPS: ReadonlySet<string> = new Set(["Fieldset", "Section"])

const GRID_ROLES: Readonly<Record<string, RoleName>> = {
  cards: "row", week: "inline", "week-summary": "inline", sections: "section", pair: "section", featured: "section", form: "row", "main-rail": "region",
}

/** The values the `gap` prop of a component takes in the Grammar's types; one that is not here fixes its own role. */
const GAPS: Readonly<Record<string, readonly RoleName[]>> = {
  Stack: ROLES,
  Cluster: ["identity", "inline", "row", "section"],
  PaneSection: ["inline", "row", "section"],
}
/** The grids whose portions are sections in their own right. */
const SECTION_GRIDS: ReadonlySet<string> = new Set(['Grid kind="pair"', 'Grid kind="sections"', 'Grid kind="featured"'])

/** A layout element (named as `GAPS` names it) and its gap role. */
interface Role {
  readonly name: string
  readonly role: RoleName
}

const isRole = (value: string | null): value is RoleName => value !== null && (ROLES as readonly string[]).includes(value)

/** The parts of a `Section` that stand over its items. */
const SECTION_HEAD = ["title", "caption", "fact", "count", "filter", "actions", "action"]

/** True for a `Section` of `items` with nothing over them: it has no head to stand 16 from, so it is one block. */
const isBareList = (opening: TSESTree.JSXOpeningElement): boolean =>
  attributeOf(opening, "items") !== undefined &&
  opening.attributes.every((each) => each.type === "JSXAttribute") &&
  SECTION_HEAD.every((head) => attributeOf(opening, head) === undefined)

/** The role of a layout element, or null when it is not a layout element or states no literal role. */
const roleOf = (context: Context, element: TSESTree.JSXElement): Role | null => {
  const opening = element.openingElement
  const name = grammarName(context, opening)
  if (name === null || !LAYOUTS.has(name)) return null
  if (name === "Stack" || name === "Cluster") {
    const gap = stringProp(opening, "gap")
    return isRole(gap) ? { name, role: gap } : null
  }
  if (name === "PaneSection") {
    if (attributeOf(opening, "gap") === undefined) return { name, role: "inline" }
    const gap = stringProp(opening, "gap")
    return isRole(gap) ? { name, role: gap } : null
  }
  if (name === "Section") return isBareList(opening) ? null : { name, role: "row" }
  if (name === "Grid") {
    const kind = stringProp(opening, "kind")
    if (kind === "cards" && attributeOf(opening, "gap") !== undefined) {
      const gap = stringProp(opening, "gap")
      if (gap === "inline") return { name: 'Grid kind="cards"', role: "inline" }
      if (gap !== "card") return null
    }
    const role = kind === null ? undefined : GRID_ROLES[kind]
    return role === undefined || kind === null ? null : { name: `${name} kind="${kind}"`, role }
  }
  // a form of groups stands its groups a section apart, as the Grammar draws it
  return { name, role: name === "Form" && holdsGroups(element) ? "section" : "row" }
}

/** True when the `.map` call-back is a function passed to a `.map` call. */
const isMapCallback = (fn: Node): boolean => {
  const call = fn.parent
  if (call?.type !== "CallExpression" || call.arguments[0] !== fn) return false
  const callee = call.callee
  return callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier" && callee.property.name === "map"
}

/** The element a node is a rendered child of, looking through fragments, conditions, `&&` and `.map`; null when it is not a child (an attribute, a call argument). */
const parentElement = (node: Node): TSESTree.JSXElement | null => {
  let child: Node = node
  for (let parent = node.parent; parent; child = parent, parent = parent.parent) {
    switch (parent.type) {
      case "JSXElement":
        if (isFragmentElement(parent)) continue
        return parent
      case "JSXFragment":
      case "JSXExpressionContainer":
      case "TSAsExpression":
      case "TSNonNullExpression":
      case "ArrayExpression":
        continue
      case "ConditionalExpression":
        if (parent.test === child) return null
        continue
      case "LogicalExpression":
        if (parent.right !== child) return null
        continue
      case "ArrowFunctionExpression":
      case "FunctionExpression":
        if (!isMapCallback(parent)) return null
        continue
      case "ReturnStatement":
        continue
      case "BlockStatement":
        if (parent.parent?.type === "ArrowFunctionExpression" || parent.parent?.type === "FunctionExpression") continue
        return null
      case "CallExpression":
        if (parent.arguments[0] !== child || !isMapCallback(child)) return null
        continue
      default:
        return null
    }
  }
  return null
}

/** True when an element renders a group of a form as its own child: what it spaces is groups, a section apart. */
const holdsGroups = (element: TSESTree.JSXElement): boolean =>
  renderedChildren(element.children).some((child) => child.type === "JSXElement" && FORM_GROUPS.has(elementNameOf(child) ?? ""))

/** How many form controls a stack renders as its own children: two or more, and it is what spaces the fields of a form. */
const fieldsOf = (context: Context, stack: TSESTree.JSXElement): number =>
  renderedChildren(stack.children).filter((child) => {
    if (child.type !== "JSXElement") return false
    const name = elementNameOf(child)
    return name !== null && FIELD_CHILDREN.has(name) && grammarName(context, child.openingElement) !== null
  }).length

/** True when `child` stands close enough in `parent`: at least one step closer, or the side-by-side sections of a pane at the pane's own section gap. */
const fits = (child: Role, parent: Role): boolean =>
  ROLES.indexOf(child.role) < ROLES.indexOf(parent.role) || (parent.name === "PaneSection" && parent.role === "section" && SECTION_GRIDS.has(child.name))

/** True for a `Stack gap="inline"` of a title and one body: its gap is title to body. */
const isTitled = (context: Context, stack: TSESTree.JSXElement): boolean => {
  const [title, body, ...more] = renderedChildren(stack.children)
  if (title?.type !== "JSXElement" || body === undefined || more.length > 0) return false
  const name = grammarName(context, title.openingElement)
  return name === "Heading" || (name === "Text" && (stringProp(title.openingElement, "role") ?? "").startsWith("label"))
}

/** What the author can write: the widest gap of the child that fits, the narrowest of the parent that does, or neither. */
const adviceFor = (child: Role, parent: Role): string => {
  const own = (GAPS[child.name] ?? []).filter((role) => fits({ ...child, role }, parent)).at(-1)
  const outer = (GAPS[parent.name] ?? []).find((role) => fits(child, { ...parent, role }))
  const steps = [own === undefined ? "" : `give \`${child.name}\` gap="${own}"`, outer === undefined ? "" : `give the \`${parent.name}\` around it gap="${outer}"`].filter((step) => step !== "")
  if (steps.length === 0) return `Neither takes a gap that fits: do not nest \`${child.name}\` in \`${parent.name}\`.`
  const said = steps.join(", or ")
  return `${said.charAt(0).toUpperCase()}${said.slice(1)}.`
}

/** A layout element nests at least one step tighter than its layout parent. */
export const gapProximity: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "GAP-PROXIMITY: a Grammar layout element stands at least one gap step closer than the layout element that contains it." },
    schema: [],
    messages: {
      fields:
        "The fields of a form stand 16px apart, and this `Stack` puts them {{pixels}}px apart. Give it gap=\"row\"; fields of another group go in a `Fieldset` of their own.",
      wide:
        "`{{child}}` ({{childRole}}, {{childPixels}}px) stands directly in `{{parent}}` ({{parentRole}}, {{parentPixels}}px): the children of a container stand at least one step closer than the container stands to its siblings, or the grouping disappears (identity 4 < inline 8 < row 16 < section 32 < region 48). {{advice}}",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    return {
      JSXElement(element) {
        const child = roleOf(context, element)
        if (child === null) return
        if (child.name === "Stack" && ROLES.indexOf(child.role) > ROLES.indexOf("row") && fieldsOf(context, element) > 1 && !holdsGroups(element)) {
          context.report({ node: element.openingElement, messageId: "fields", data: { pixels: PIXELS[child.role] } })
          return
        }
        const container = parentElement(element)
        if (container === null) return
        const containerName = grammarName(context, container.openingElement)
        if (containerName === null || RESETS.has(containerName)) return
        const parent = roleOf(context, container)
        if (parent === null) return
        if (fits(child, parent)) return
        // A main-rail grid fixes its own role and region is the top of the scale: nothing is compared with it, in either direction.
        if (parent.name === 'Grid kind="main-rail"' || child.name === 'Grid kind="main-rail"') return
        // A row stack or a form grid in a Form, a Fieldset or a row stack of fields repeats the form's own step: the fields and what follows them stand 16 apart.
        const spacesFields = containerName === "Form" || containerName === "Fieldset" || (containerName === "Stack" && fieldsOf(context, container) > 0)
        if (child.role === "row" && parent.role === "row" && spacesFields && child.name !== "Section" && child.name !== "Fieldset") return
        // The two ends of a row are parted by the free room, not by the gap.
        if (containerName === "Cluster" && stringProp(container.openingElement, "justify") === "between") return
        // Cards are surfaces: each has its own edge, so their gap is not read against the one around the grid.
        if (child.name === 'Grid kind="cards"' && child.role === "row") return
        // A title stands 8 over its body, and the parts of the body keep their own 16 or 32.
        if (containerName === "Stack" && parent.role === "inline" && (child.role === "row" || child.role === "section") && isTitled(context, container)) return
        // A form on a page is a Section and a Form: the Section's gap is head to body, the Form's is field to field.
        if (containerName === "Section" && (child.name === "Form" || child.name === "Fieldset")) return
        context.report({
          node: element.openingElement,
          messageId: "wide",
          data: {
            child: child.name, childRole: child.role, childPixels: PIXELS[child.role],
            parent: parent.name, parentRole: parent.role, parentPixels: PIXELS[parent.role],
            advice: adviceFor(child, parent),
          },
        })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "gap-proximity": gapProximity,
})
