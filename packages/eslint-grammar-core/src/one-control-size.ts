import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "@starci/eslint-canon-fe/lib/scope.mjs"
import { attributeOf, grammarName, literalString } from "./lib/grammar-jsx.ts"
import { defineFamilyRules, defineRule } from "./lib/rule-contract.ts"

/**
 * ONE CONTROL SIZE (ONE-CONTROL-SIZE, owner 2026-12-02: "mặc định là input, select, accordion,... nó là size này bất kể cùng hàng hay lệch hàng;
 * button cũng thế, k có button nhỏ hơn"). Every Grammar control has ONE height, the field height 40 (`--starci-core-field-min-height`), wherever
 * it stands: a page head, a toolbar, a form, a card, a drawer, a pane head, a phone. There is no smaller Button, IconButton or field. Since
 * @starci/grammar 0.64.49 the deprecated `size="sm"` renders exactly as the default; this rule asks the call site to drop it, so no new small
 * control is written. The rendered half is the DNA law DNA-COMMON-ONE-CONTROL-SIZE.
 *
 * WHAT IT READS. A Grammar `Button`, `IconButton`, `Input`, `Select`, `ComboBox`, `SearchField` or `NumberField` in product source with a literal
 * `size` of `sm` or `xs` (message `small`). The fix removes the attribute (the default is the one size).
 *
 * WHAT IT LEAVES ALONE. `size="md"`, `size="lg"` (the landing hero step, never smaller), a `size` that is not a literal, a `Select`
 * `appearance="compact"` (a look at the one height, not a smaller step), the sizes of marks and labels that are not controls (`Avatar`, `Badge`,
 * `Spinner`, `Text`, `TagGroup`, `Dialog`), other components and non-product source.
 *
 * It is a counting rule (`COUNTING` in index.ts): reported and counted at warn while the apps drop their `size="sm"`, then blocking.
 */

/** The Grammar controls whose `size` once had a smaller step. */
const CONTROLS: ReadonlySet<string> = new Set(["Button", "IconButton", "Input", "Select", "ComboBox", "SearchField", "NumberField"])

/** The steps below the one control size. */
const SMALL: ReadonlySet<string> = new Set(["sm", "xs"])

/** A Grammar control written at a step below the one control size. */
export const oneControlSize: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    fixable: "code",
    docs: { description: "ONE-CONTROL-SIZE: a Grammar control is the one control size (40); a Button, IconButton or field never takes size=\"sm\" or \"xs\"." },
    schema: [],
    messages: {
      small:
        "`{{name}} size=\"{{size}}\"` asks for a control below the one control size. Every Grammar control is 40 tall wherever it stands (a page head, a toolbar, a card, a row, a drawer, a phone), and `size=\"{{size}}\"` already renders as the default: drop the attribute.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    return {
      JSXOpeningElement(opening: TSESTree.JSXOpeningElement) {
        const name = grammarName(context, opening)
        if (name === null || !CONTROLS.has(name)) return
        const attribute = attributeOf(opening, "size")
        const size = literalString(attribute)
        if (attribute === undefined || size === null || !SMALL.has(size)) return
        const text = context.sourceCode.text
        // the attribute and the one space before it go, so the element reads as if it was never written
        const start = attribute.range[0] > 0 && /\s/.test(text.charAt(attribute.range[0] - 1)) ? attribute.range[0] - 1 : attribute.range[0]
        context.report({ node: attribute as never, messageId: "small", data: { name, size }, fix: (fixer) => fixer.removeRange([start, attribute.range[1]]) })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = {
  "one-control-size": oneControlSize,
}

defineFamilyRules(rules, "knowledge/ui/presentation/grammar-laws.yaml#ONE-CONTROL-SIZE")

/** The rule runs in the counting cohort (index.ts `COUNTING`): a warning until both apps drop `size="sm"`. */
export const recommended: Record<string, "warn"> = { "starci-grammar/one-control-size": "warn" }
