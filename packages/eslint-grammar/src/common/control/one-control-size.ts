import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../../shared/scope.ts"
import { attributeOf, grammarName, literalString } from "../../lib/grammar-jsx.ts"
import { defineFamilyRules, defineRule } from "../../lib/rule-contract.ts"
import { leavesFragments } from "../../lib/leaves-fragments.ts"

/**
 * `one-control-size` (ONE-CONTROL-SIZE): a Button, an IconButton and a field have one height, the field height (40 on a desk, 44 on a phone), wherever they
 * stand. The large step (`size="lg"`, 48) is the call to action of a landing hero and nothing else's. The other right way, a larger control for the main
 * command of a page, is not ours. A smaller step does not exist: the types refuse it.
 *
 * WHAT IT LETS THROUGH: a `size` that is no literal, and any file below a `landing`, `hero` or `marketing` folder or a `Landing...` or `Hero...` one.
 */
const CONTROLS: ReadonlySet<string | null> = new Set(["Button", "IconButton"])

/** Where the hero of a landing page is drawn. */
const LANDING_PATH = /[\\/](?:landing|hero|marketing)[\\/]|(?:Landing|Hero)[^\\/]*[\\/]/

/** One control height. */
export const oneControlSize: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "ONE-CONTROL-SIZE: a control has one height; `size=\"lg\"` is for the call to action of a landing hero." },
    schema: [],
    messages: {
      large: "`{{name}} size=\"lg\"` stands higher than every control beside it. Drop `size`: a control is 40 on a desk and 44 on a phone, and `lg` is for the call to action of a landing hero.",
    },
  },
  create(context) {
    if (!isProductSource(context) || LANDING_PATH.test(context.filename)) return {}
    return {
      JSXOpeningElement(opening: TSESTree.JSXOpeningElement) {
        const name = grammarName(context, opening)
        const size = attributeOf(opening, "size")
        if (CONTROLS.has(name) && size !== undefined && literalString(size) === "lg") context.report({ node: size as never, messageId: "large", data: { name: name ?? "" } })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "one-control-size": oneControlSize,
})

defineFamilyRules(rules, "packages/grammar/contract/token/size.yaml")
