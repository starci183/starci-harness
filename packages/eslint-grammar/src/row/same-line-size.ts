import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../shared/scope.ts"
import { defineFamilyRules, defineRule } from "../lib/rule-contract.ts"
import { attributeOf, elementOf, grammarBindings, literalAttribute } from "../lib/row-context.ts"
import { leavesFragments } from "../lib/leaves-fragments.ts"

/**
 * The same line size law (`FE_SAME_LINE_SIZE`): one line, one size. The `Text` children that stand side by side on one line,
 * the direct children of one `Cluster` (and of a `Text` that holds `Text` runs, whose own size starts the line), share one `size`; an absent `size` is `md`, and `sm` is the same 14 step as `md` (the final type scale), so only 14 vs 12 (`xs`) vs display (`figure`) mixes are findings.
 *
 * WHAT IT READS. The direct `Text` children of a `Cluster` or a `Text`, through fragments, `cond && <Text />` and ternaries. A
 * `Text` whose `size` is not a literal (a variable, a spread) is skipped. A `Badge`, `StatusDot`, `Chip` or `TagGroup` is not a
 * `Text`, so it is exempt. The first `Text` sets the line's size; each later `Text` of another size is a finding.
 *
 * A FIGURE'S UNIT. A price's "/tháng" or a count's "người" is lighter than its value (contexts/ui/structure/rank/key-figure.yaml) and belongs to it: it is the figure's
 * own `unit` (`<Text role="figure" unit="/tháng">490.000đ</Text>`), which Grammar draws on the value's line, never a second, smaller
 * `Text` beside or inside the figure (message `unit`, the fix named). A `unit` on a `Text` whose literal role is not `figure` or
 * `display.figure` (no role is `body`) is refused (message `unitRole`): elsewhere it would mix two sizes on one line by the back door.
 */

/** The roles that own a unit: the figure steps. */
const FIGURE_STEPS: ReadonlySet<string> = new Set(["figure", "display.figure"])

/** The line containers: a Cluster lays its children on one line, a Text holds runs. */
const LINES: ReadonlySet<string> = new Set(["Cluster", "Text"])

/** The size step a Text states: its literal `size` (`sm` folds into `md`, both 14), `md` when it has none, null when it cannot be read. */
/** The size step of each type role, in the names of the `size` steps where one is the same size. */
const ROLE_STEP: Readonly<Record<string, string>> = {
  figure: "figure", "title.page": "title.page", "title.section": "title.section", "label.item": "md", body: "md",
  "label.field": "label.field", "label.group": "xs", caption: "xs", badge: "xs", code: "xs",
  "display.hero": "display.hero", "display.section": "display.section", "display.figure": "display.figure", lead: "lead", "title.card": "title.card",
}

const sizeOf = (opening: TSESTree.JSXOpeningElement): string | null => {
  if (opening.attributes.some((entry) => entry.type === "JSXSpreadAttribute")) return null
  if (attributeOf(opening, "role") !== null) {
    const role = literalAttribute(opening, "role")
    return role === null ? null : ROLE_STEP[role] ?? null
  }
  if (attributeOf(opening, "size") === null) return "md"
  const size = literalAttribute(opening, "size")
  return size === "sm" ? "md" : size
}

export const sameLineSize: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "FE_SAME_LINE_SIZE: the Text children of one Cluster line share one size." },
    schema: [],
    messages: {
      mixed:
        "This Text is `{{size}}` and its line's first Text is `{{first}}`. One line, one size: sizes are 14 (md, sm), 12 (xs, for a small name such as a meta line, count or timestamp) and display (figure): give every Text of the line the same step. A Badge or a chip may stay as it is.",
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

defineFamilyRules(rules, "contexts/ui/structure/type/same-line.yaml")

/** Every rule of this law is an error. */
export const recommended: Record<string, "error"> = Object.fromEntries(Object.keys(rules).map((name): [string, "error"] => [`starci-grammar/${name}`, "error"]))
