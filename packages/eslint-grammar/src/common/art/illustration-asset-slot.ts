import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../../shared/scope.ts"
import { defineFamilyRules, defineRule } from "../../lib/rule-contract.ts"
import { leavesFragments } from "../../lib/leaves-fragments.ts"
/**
 * The illustration asset-slot law (HFS `fe-illustration-asset-slot-missing` `FE_ILLUSTRATION_ASSET_SLOT_MISSING`): every `Illustration` stays tied to the asset workflow's request.
 *
 * WHAT IT READS. `assetSlot` on every `Illustration` element (`Illustration` or `<ns>.Illustration`); a spread attribute may carry it, so an
 * element with a spread is not judged.
 *
 * WHERE IT APPLIES. Product source (`isProductSource`: the route, feature, component, hook, foundation, module and transport
 * tiers and the workspace packages). A script or a file no slot owns is not judged.
 */

/** The component that renders decorative or generated character art. */
const RENDERER = "Illustration"

/** The element name of a JSX name: `Illustration`, or `G.Illustration` as `Illustration`. */
const nameOf = (name: TSESTree.JSXTagNameExpression): string | null => {
  if (name.type === "JSXIdentifier") return name.name
  if (name.type === "JSXMemberExpression") return name.property.name
  return null
}

/** True when an attribute names nothing: no value, an empty string, or `undefined`. */
const namesNothing = (attribute: TSESTree.JSXAttribute): boolean => {
  const value = attribute.value
  if (value === null) return true
  if (value.type === "Literal") return value.value === ""
  if (value.type !== "JSXExpressionContainer") return false
  const expression = value.expression
  if (expression.type === "JSXEmptyExpression") return true
  if (expression.type === "Identifier") return expression.name === "undefined"
  if (expression.type === "Literal") return expression.value === "" || expression.value === null
  if (expression.type === "TemplateLiteral") return expression.expressions.length === 0 && expression.quasis.every((quasi) => quasi.value.cooked === "")
  return false
}

/** Every `Illustration` names the asset slot its art was requested under. */
export const illustrationAssetSlotRequired: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`fe-illustration-asset-slot-missing`: every Grammar Illustration names its asset slot (assetSlot), tying the rendered art to the asset workflow's request." },
    schema: [],
    messages: {
      missing:
        "This `Illustration` names no `assetSlot`: nothing ties the art it draws to the asset workflow's request, so a drawing, a test or an audit cannot tell which slot it fills. Pass `assetSlot` (and `assetSha256` once the file is delivered).",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    return {
      JSXOpeningElement(opening) {
        if (nameOf(opening.name) !== RENDERER) return
        if (opening.attributes.some((attribute) => attribute.type === "JSXSpreadAttribute")) return
        const slot = opening.attributes.find((attribute): attribute is TSESTree.JSXAttribute => attribute.type === "JSXAttribute" && attribute.name.type === "JSXIdentifier" && attribute.name.name === "assetSlot")
        if (slot === undefined || namesNothing(slot)) context.report({ node: opening, messageId: "missing" })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "illustration-asset-slot-required": illustrationAssetSlotRequired,
})

defineFamilyRules({ "illustration-asset-slot-required": illustrationAssetSlotRequired }, "packages/hfs/catalog/rule/fe-ui/fe-illustration-asset-slot-missing.yaml")

