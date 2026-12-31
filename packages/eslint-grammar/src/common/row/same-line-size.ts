import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../../shared/scope.ts"
import { defineRule } from "../../lib/rule-contract.ts"
import { attributeOf, elementOf, grammarBindings, literalAttribute } from "../../lib/row-context.ts"
import { leavesFragments } from "../../lib/leaves-fragments.ts"
import type { TEXT_ROLES } from "../../shared/grammar-scale.generated.ts"

/**
 * The same line size law (`FE_SAME_LINE_SIZE`): one line, one size. The `Text` children that stand side by side on one line,
 * the direct children of one `Cluster` (and of a `Text` that holds `Text` runs, whose own role starts the line), share one size step; an absent
 * `role` is `body` (14), so only 14 vs 12 (`caption`, `badge`, ...) vs display (`figure`) mixes are findings.
 *
 * WHAT IT READS. The direct `Text` children of a `Cluster` or a `Text`, through fragments, `cond && <Text />` and ternaries. A
 * `Text` whose `role` is not a literal (a variable, a spread) is skipped, and so is one that carries `size`, which `Text` does not have: its type says so.
 * A `Badge`, `StatusDot`, `Chip` or `TagGroup` is not a `Text`, so it is exempt. The first `Text` sets the line's size; each later `Text` of another size is a finding.
 *
 * A FIGURE'S UNIT. A price's "/tháng" or a count's "người" is lighter than its value and belongs to it: it is the figure's
 * own `unit` (`<Text role="figure" unit="/tháng">490.000đ</Text>`), which Grammar draws on the value's line, never a second, smaller
 * `Text` beside or inside the figure (message `unit`, the fix named). A `unit` on a `Text` whose literal role is not `figure` or
 * `display.figure` (no role is `body`) is refused (message `unitRole`): elsewhere it would mix two sizes on one line by the back door.
 */

/** The roles that own a unit: the figure steps. */
const FIGURE_STEPS: ReadonlySet<string> = new Set(["figure", "display.figure"])

/** The line containers: a Cluster lays its children on one line, a Text holds runs. */
const LINES: ReadonlySet<string> = new Set(["Cluster", "Text"])

/** The size step of each type role; roles of one size share a step. A new role of the Grammar fails to compile here until it has one. */
const ROLE_STEP: Readonly<Record<(typeof TEXT_ROLES)[number], string>> = {
  figure: "figure", "title.page": "title.page", "title.section": "title.section", "label.item": "14", body: "14",
  "label.field": "label.field", "label.group": "12", caption: "12", badge: "12", code: "12",
  "display.hero": "display.hero", "display.section": "display.section", "display.figure": "display.figure", lead: "lead", "title.card": "title.card",
  "reading.title": "reading.title", "reading.body": "reading.body",
}

/** The size step a Text states by its literal `role` (none is `body`), or null when it cannot be read. */
const sizeOf = (opening: TSESTree.JSXOpeningElement): string | null => {
  if (opening.attributes.some((entry) => entry.type === "JSXSpreadAttribute") || attributeOf(opening, "size") !== null) return null
  if (attributeOf(opening, "role") === null) return ROLE_STEP.body
  const role = literalAttribute(opening, "role")
  return role === null ? null : (ROLE_STEP as Readonly<Record<string, string>>)[role] ?? null
}

export const sameLineSize: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "FE_SAME_LINE_SIZE: the Text children of one Cluster line share one size." },
    schema: [],
    messages: {
      mixed:
        "This Text is `{{size}}` and its line's first Text is `{{first}}`. One line, one size: the steps are 14 (body, `label.item`), 12 (`caption`, for a small name such as a meta line, count or timestamp) and display (`figure`): give every Text of the line a role of the same step. A Badge or a chip may stay as it is.",
      unit:
        "This Text is `{{size}}` beside a `{{first}}` figure on one line. A figure's lighter unit (a price's \"/tháng\", a count's \"người\") is the figure's own `unit`: `<Text role=\"{{first}}\" unit=\"/tháng\">490.000đ</Text>`, never a second Text.",
      unitRole:
        "`unit` belongs to a figure: this Text is `{{role}}`. Give it `role=\"figure\"` (or `\"display.figure\"` on the site) when it states a value, else write the unit in its copy.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    let bound: ReadonlyMap<string, string> = new Map()

    /** The Text elements that are direct children of a line, unwrapped through fragments, logical and conditional expressions. */
    const textsOf = (children: readonly TSESTree.Node[]): TSESTree.JSXElement[] => {
      const found: TSESTree.JSXElement[] = []
      const visit = (node: TSESTree.Node | null): void => {
        if (node === null) return
        switch (node.type) {
          case "JSXElement":
            if (elementOf(node.openingElement, bound).grammar === "Text") found.push(node)
            return
          case "JSXFragment":
            node.children.forEach(visit)
            return
          case "JSXExpressionContainer":
            visit(node.expression)
            return
          case "LogicalExpression":
            visit(node.right)
            return
          case "ConditionalExpression":
            visit(node.consequent)
            visit(node.alternate)
            return
          default:
        }
      }
      children.forEach(visit)
      return found
    }

    return {
      Program(program: TSESTree.Program) {
        bound = grammarBindings(program)
      },
      JSXElement(element: TSESTree.JSXElement) {
        const { grammar } = elementOf(element.openingElement, bound)
        if (grammar === "Text" && attributeOf(element.openingElement, "unit") !== null) {
          const opening = element.openingElement
          const role = attributeOf(opening, "role") === null ? "body" : literalAttribute(opening, "role")
          if (role !== null && !FIGURE_STEPS.has(role)) context.report({ node: opening, messageId: "unitRole", data: { role } })
        }
        if (grammar === null || !LINES.has(grammar)) return
        let first: string | null = grammar === "Text" ? sizeOf(element.openingElement) : null
        for (const text of textsOf(element.children)) {
          const size = sizeOf(text.openingElement)
          if (size === null) continue
          if (first === null) first = size
          else if (size !== first) context.report({ node: text.openingElement, messageId: FIGURE_STEPS.has(first) && !FIGURE_STEPS.has(size) ? "unit" : "mixed", data: { size, first } })
        }
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "same-line-size": sameLineSize,
})
