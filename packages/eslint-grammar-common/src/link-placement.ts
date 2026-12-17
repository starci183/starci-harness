import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "@starci/eslint-canon-fe/lib/scope.mjs"
import { attributeOf, grammarName, literalString } from "./lib/grammar-jsx.ts"
import { defineFamilyRules, defineRule } from "./lib/rule-contract.ts"
import type { Context } from "./lib/types.ts"

/**
 * LINK PLACEMENT (LINK-PLACEMENT, owner 2026-12-03). The `link` look (a Button or IconButton that paints nothing) is ONLY for a button in a TIGHT spot:
 * a per-row or per-cell action repeated down a list or table, an action inside a narrow frame head (explorer head, side panel tab strip, pane head), an
 * action inside another control (attach, mic in an input or the composer), one of several same-kind icon actions side by side. Page header actions,
 * dialog and form footers, an empty state's call to action and a single row action a person must take now are `border` or `primary`.
 *
 * WHAT IT READS. A Grammar `Button` or `IconButton` with a literal `variant="link"` in product source that stands inside (message `misplaced`):
 *   - the `actions` of a Grammar `PageHeader`, or the `actions` key of the `header` object of a Grammar `Page`;
 *   - the `footer` of a Grammar `Dialog`, `Drawer` or `AlertDialog`.
 *
 * WHAT IT LEAVES ALONE. `link` anywhere else (a row, a cell, a narrow head, inside a control), every other look, a `variant` that is not a literal, and
 * non-product source. The tight spots themselves are judged in review (`button.choose.variant` row `link`).
 *
 * A hint (owner 2026-12-03: "at warn level"): it runs in the counting cohort (`COUNTING` in index.ts) and never fails a gate.
 */

/** The slots where a button stands out in the open, by the Grammar component that owns them. */
const OPEN_SLOTS: Readonly<Record<string, ReadonlySet<string>>> = {
  PageHeader: new Set(["actions"]),
  Dialog: new Set(["footer"]),
  Drawer: new Set(["footer"]),
  AlertDialog: new Set(["footer"]),
}

type Parented = TSESTree.Node & { readonly parent?: TSESTree.Node }

/** The open slot a node stands in (`PageHeader actions`, `Page header.actions`, `Dialog footer`), or null. */
const openSlotOf = (context: Context, node: Parented): string | null => {
  let child: Parented = node
  let parent = (node.parent ?? undefined) as Parented | undefined
  let viaActionsKey = false
  while (parent != null) {
    if (parent.type === "Property" && parent.key.type === "Identifier" && parent.key.name === "actions" && parent.value === child) viaActionsKey = true
    if (parent.type === "JSXAttribute" && parent.name.type === "JSXIdentifier") {
      const opening = parent.parent as TSESTree.JSXOpeningElement
      const owner = grammarName(context, opening)
      const slot = parent.name.name
      if (owner !== null && OPEN_SLOTS[owner]?.has(slot) === true) return `${owner} ${slot}`
      if (owner === "Page" && slot === "header" && viaActionsKey) return "Page header.actions"
    }
    child = parent
    parent = (parent.parent ?? undefined) as Parented | undefined
  }
  return null
}

/** A `link` Button or IconButton in a page header, a dialog footer or another open slot. */
export const linkPlacement: Rule.RuleModule = defineRule({
  meta: {
    type: "suggestion",
    docs: { description: "LINK-PLACEMENT: variant=\"link\" is only for a button in a tight spot; page header actions and dialog footers are border or primary." },
    schema: [],
    messages: {
      misplaced:
        "`{{name}} variant=\"link\"` stands in `{{slot}}`, an open spot. `link` is only for a button in a tight spot (a repeated row or cell action, a narrow frame head, inside another control, one of several same-kind icon actions); a page header action or a dialog footer is `border` (or the view's one `primary`).",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    return {
      JSXOpeningElement(opening: TSESTree.JSXOpeningElement) {
        const name = grammarName(context, opening)
        if (name !== "Button" && name !== "IconButton") return
        if (literalString(attributeOf(opening, "variant")) !== "link") return
        const slot = openSlotOf(context, opening as Parented)
        if (slot !== null) context.report({ node: opening as never, messageId: "misplaced", data: { name, slot } })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = {
  "link-placement": linkPlacement,
}

defineFamilyRules(rules, "knowledge/ui/presentation/grammar-laws.yaml#LINK-PLACEMENT")

/** The rule runs in the counting cohort (index.ts `COUNTING`): a hint at warn. */
export const recommended: Record<string, "warn"> = { "starci-grammar/link-placement": "warn" }
