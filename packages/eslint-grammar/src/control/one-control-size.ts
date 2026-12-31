import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../shared/scope.ts"
import { attributeOf, grammarName, literalString } from "../lib/grammar-jsx.ts"
import { defineFamilyRules, defineRule } from "../lib/rule-contract.ts"
import { leavesFragments } from "../lib/leaves-fragments.ts"

/**
 * ONE CONTROL SIZE (ONE-CONTROL-SIZE). Every Grammar control has ONE height, the field height (`--starci-core-field-min-height`: 40 on a desk, 44
 * on a phone), wherever it stands: a page head, a toolbar, a form, a card, a drawer, a pane head. There is no smaller Button, IconButton or field. Since
 * @starci/grammar 0.64.49 the deprecated `size="sm"` renders exactly as the default; this rule asks the call site to drop it, so no new small
 * control is written. The truth is packages/grammar/contract/token/size.yaml.
 *
 * WHAT IT READS. A Grammar `Button`, `IconButton`, `Input`, `Select`, `ComboBox`, `SearchField` or `NumberField` in product source with a literal
 * `size` of `sm` or `xs` (message `small`). The fix removes the attribute (the default is the one size).
 *
 * WHAT IT LEAVES ALONE. `size="md"`, `size="lg"` (the landing hero step, never smaller), a `size` that is not a literal, a `Select`
 * `appearance="compact"` (a look at the one height, not a smaller step), the sizes of marks and labels that are not controls (`Avatar`, `Badge`,
 * `Spinner`, `Text`, `TagGroup`, `Dialog`), other components and non-product source.
 *
 * Runs at error alongside every other Grammar family rule.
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
    docs: { description: "ONE-CONTROL-SIZE: a Grammar control is the one control size (40 on a desk, 44 on a phone); a Button, IconButton or field never takes size=\"sm\" or \"xs\"." },
    schema: [],
    messages: {
      small:
        "`{{name}} size=\"{{size}}\"` asks for a control below the one control size. Every Grammar control has one height wherever it stands (a page head, a toolbar, a card, a row, a drawer), 40 on a desk and 44 on a phone, and `size=\"{{size}}\"` already renders as the default: drop the attribute.",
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
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "one-control-size": oneControlSize,
})

defineFamilyRules(rules, "packages/grammar/contract/token/size.yaml")

/** Controls below the one control size are an error. */
export const recommended: Record<string, "error"> = { "starci-grammar/one-control-size": "error" }
