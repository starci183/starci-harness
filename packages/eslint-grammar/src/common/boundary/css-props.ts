/** Rules for named React props, ordinary children, and local visual ownership. */

import type { TSESTree } from "@typescript-eslint/utils"
import { defineRule, type Node } from "../../shared/rule.ts"
import { isComponentFile, isProductSource, kindOfFile } from "../../shared/scope.ts"
import type { Rule as EslintRule } from "eslint"
import { eslintRules } from "../../shared/eslint-boundary.ts"
import { exemptFragmentRules } from "../../shared/fragment.ts"
import { defineFamilyRules } from "../../lib/rule-contract.ts"

/** The key of a node that names a member (`key`), or the property of a member access. */
const memberKey = (node: Node | null | undefined): Node | undefined => {
  if (!node) return undefined
  if ("key" in node && node.key) return node.key
  return "property" in node ? node.property : undefined
}

const propertyName = (node: Node | null | undefined): string | null => {
  const key = memberKey(node)
  if (!key) return null
  if (key.type === "Identifier") return key.name
  if (key.type === "Literal" && typeof key.value === "string") return key.value
  return null
}

/** Prevent callers from styling internal component parts through named CSS props. */
export const noPerPartClassNameProp = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Components do not expose per-part class name props." },
    schema: [],
    messages: { perPart: "Keep internal part styling owned by the component." },
  },
  create(context) {
    if (!isComponentFile(context)) return {}
    return { TSPropertySignature(node) { const name = propertyName(node); if (name && name !== "className" && /^[a-z][A-Za-z0-9]*ClassName$/.test(name)) context.report({ node, messageId: "perPart" }) } }
  },
})

/** Keep layout APIs semantic rather than exposing raw CSS decisions above leaves. */
export const noPublicFrameCssProps = defineRule({
  meta: { type: "problem", docs: { description: "Non-leaf component props do not expose CSS-shaped frame decisions." }, schema: [], messages: { css: "Move {{prop}} into component-owned layout behavior." } },
  create(context) {
    if (!isComponentFile(context) || kindOfFile(context) === "leaves") return {}
    const cssProps = new Set(["gap", "padding", "align", "justify", "className", "classNames", "style", "inline", "nested"])
    return { TSPropertySignature(node) { const name = propertyName(node); if (name !== null && cssProps.has(name)) context.report({ node, messageId: "css", data: { prop: name } }) } }
  },
})

/** Prevent utility types from reintroducing public styling doors. */
export const noCssDoorTypeLaundering = defineRule({
  meta: { type: "problem", docs: { description: "Omit, Pick, and Exclude cannot hide styling props." }, schema: [], messages: { utility: "Remove {{prop}} from the owning public type instead of hiding it with {{utility}}." } },
  create(context) {
    if (!isProductSource(context)) return {}
    return { TSTypeReference(node) { const utility = node.typeName.type === "Identifier" ? node.typeName.name : null; const params = node.typeArguments?.params || []; if (!utility || !["Omit", "Pick", "Exclude"].includes(utility)) return; const second = params[1]; const keys = second?.type === "TSLiteralType" ? [literalValue(second)] : second !== undefined && "types" in second ? second.types.map((item) => (item.type === "TSLiteralType" ? literalValue(item) : undefined)) : []; const prop = keys.find((key): key is string => typeof key === "string" && ["className", "classNames", "style"].includes(key)); if (prop) context.report({ node, messageId: "utility", data: { utility, prop } }) } }
  },
})

/** The top-level declaration of a type name in this file (`interface X` or `type X = ...`), or null. */
/** The value a literal type spells (`"a"`, `1`, `true`); undefined for a template or unary literal type. */
const literalValue = (type: TSESTree.TSLiteralType): unknown => ("value" in type.literal ? type.literal.value : undefined)

export const rules: Readonly<Record<string, EslintRule.RuleModule>> = defineFamilyRules(eslintRules(exemptFragmentRules({
  "no-per-part-classname-prop": noPerPartClassNameProp,
  "no-public-frame-css-props": noPublicFrameCssProps,
  "no-css-door-type-laundering": noCssDoorTypeLaundering,
})), "contexts/code/fe.md")
