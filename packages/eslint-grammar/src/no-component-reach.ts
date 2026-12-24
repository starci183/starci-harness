/**
 * No component reach (A06): application code never reaches into a Grammar component's internal DOM
 * via Tailwind arbitrary descendant/child variants (`[&_svg]`, `[&_*]`, `[&>*]`, `[&_[data-...]]`,
 * `[&_img]`, `[&_h2]`, etc.) on a Grammar component or its immediate wrapper, and never overrides a
 * Grammar component's size, scale, position or stacking via `className` (`size-*`, `w-*`, `h-*`,
 * `aspect-*`, `scale-*`, `z-*`, `absolute`, `fixed`).
 *
 * A Grammar component owns its internal structure, size ladder and stacking. When a variant or
 * layout capability is missing, add it to Grammar first and compose the prop.
 *
 * Runs even inside `<Fragment>` regions: `<Fragment>` is for non-Grammar blocks, never for
 * reaching into or restyling a Grammar component rendered inside one.
 */
import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { unwrap, variableOf } from "./shared/bindings.ts"
import { isProductSource } from "./shared/scope.ts"
import { typedClassStrings } from "./shared/typed-class-values.ts"
import { attributeOf, grammarName, renderedChildren } from "./lib/grammar-jsx.ts"
import { defineFamilyRules, defineRule } from "./lib/rule-contract.ts"
import type { Context, Node } from "./lib/types.ts"

/** Class-combining helpers whose arguments are class strings. */
const CLASS_JOIN_HELPERS: ReadonlySet<string> = new Set([
  "cn",
  "clsx",
  "cx",
  "classNames",
  "classnames",
  "twMerge",
])

/** Size, scale, position and stacking utilities forbidden on a Grammar component's className. */
const LAYOUT_OVERRIDE_UTILITY = /^(?:(?:size|w|h|aspect|scale|z)-.+|absolute|fixed)$/

/** Split a Tailwind class token into its variant prefixes and final utility, respecting `[...]` depth. */
const splitVariants = (token: string): { readonly variants: readonly string[]; readonly utility: string } => {
  const variants: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < token.length; i++) {
    const ch = token[i]
    if (ch === "[") depth++
    else if (ch === "]" && depth > 0) depth--
    else if (ch === ":" && depth === 0) {
      variants.push(token.slice(start, i))
      start = i + 1
    }
  }
  return { variants, utility: token.slice(start) }
}

/**
 * True when a Tailwind variant reaches into descendant or child elements:
 * - arbitrary variants containing `&` followed by a descendant (`_`) or child (`>`) combinator
 *   at bracket depth 0 inside `[...]` (e.g. `[&_svg]`, `[&_*]`, `[&>*]`, `[&_[data-slot=icon]]`,
 *   `[&_img]`, `[&_h2]`, `[&:hover_svg]`, `[&_.starci-core-footer-main]`);
 * - Tailwind v4 child/descendant shorthands `*` and `**`.
 *
 * Self-targeting arbitrary variants such as `[&:hover]`, `[&[data-active]]`, `[&:nth-child(2)]`
 * or `[&[data-foo_bar]]` (underscore inside an attribute bracket) return false.
 */
export const isReachVariant = (variant: string): boolean => {
  if (variant === "*" || variant === "**") return true
  if (!variant.startsWith("[") || !variant.endsWith("]")) return false
  const inner = variant.slice(1, -1)
  let depth = 0
  let sawAmpersand = false
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]
    if (ch === "[") {
      depth++
      continue
    }
    if (ch === "]" && depth > 0) {
      depth--
      continue
    }
    if (depth !== 0) continue
    if (ch === "&") {
      sawAmpersand = true
      continue
    }
    if (sawAmpersand && (ch === "_" || ch === ">")) return true
  }
  return false
}

/**
 * True when a Tailwind utility (with variant prefixes already stripped) sets size, scale,
 * position (`absolute` / `fixed`) or stacking (`z-*`), including `!` important and `-` negative forms.
 */
export const isLayoutOverrideUtility = (utility: string): boolean => {
  const bare = utility.replace(/^!/, "").replace(/!$/, "").replace(/^-/, "")
  return LAYOUT_OVERRIDE_UTILITY.test(bare)
}

/** Find the first arbitrary-variant reach token and/or first layout-override token in a list of class strings. */
const findViolations = (
  texts: readonly string[],
  checkLayoutOverrides: boolean,
): { readonly arbitraryVariant: string | null; readonly layoutOverride: string | null } => {
  let arbitraryVariant: string | null = null
  let layoutOverride: string | null = null
  for (const text of texts) {
    for (const token of text.split(/\s+/)) {
      if (token.length === 0) continue
      const { variants, utility } = splitVariants(token)
      if (variants.some((variant) => isReachVariant(variant))) {
        if (arbitraryVariant === null) arbitraryVariant = token
        continue
      }
      if (checkLayoutOverrides && layoutOverride === null && isLayoutOverrideUtility(utility)) {
        layoutOverride = token
      }
      if (arbitraryVariant !== null && (!checkLayoutOverrides || layoutOverride !== null)) {
        return { arbitraryVariant, layoutOverride }
      }
    }
  }
  return { arbitraryVariant, layoutOverride }
}

/** Resolve a local `const` object property when `obj.prop` references a same-file object literal. */
const resolveLocalMember = (context: Context, node: TSESTree.MemberExpression): TSESTree.Expression | null => {
  if (node.computed || node.object.type !== "Identifier" || node.property.type !== "Identifier") return null
  const variable = variableOf(context, node.object)
  const def = variable?.defs.find((entry) => entry.type === "Variable")
  if (def?.type !== "Variable" || def.node.init === null) return null
  const init = unwrap(def.node.init)
  if (init.type !== "ObjectExpression") return null
  const keyName = node.property.name
  for (const prop of init.properties) {
    if (prop.type !== "Property" || prop.computed) continue
    const matched =
      (prop.key.type === "Identifier" && prop.key.name === keyName) ||
      (prop.key.type === "Literal" && prop.key.value === keyName)
    if (matched) return prop.value as TSESTree.Expression
  }
  return null
}

/** Collect static class strings reachable from a JSX attribute expression (same-file AST + typed imports). */
const collectClassStrings = (context: Context, rawNode: Node | null | undefined, seen: Set<Node>, out: string[]): void => {
  if (rawNode === null || rawNode === undefined) return
  const node = unwrap(rawNode)
  if (seen.has(node)) return
  seen.add(node)

  switch (node.type) {
    case "JSXExpressionContainer":
      collectClassStrings(context, node.expression, seen, out)
      return
    case "Literal":
      if (typeof node.value === "string" && node.value.length > 0) out.push(node.value)
      return
    case "TemplateLiteral":
      for (const quasi of node.quasis) {
        const text = quasi.value.cooked ?? quasi.value.raw
        if (text.length > 0) out.push(text)
      }
      for (const expr of node.expressions) collectClassStrings(context, expr, seen, out)
      return
    case "ArrayExpression":
      for (const element of node.elements) {
        if (element !== null && element.type !== "SpreadElement") collectClassStrings(context, element, seen, out)
      }
      return
    case "ConditionalExpression":
      collectClassStrings(context, node.consequent, seen, out)
      collectClassStrings(context, node.alternate, seen, out)
      return
    case "LogicalExpression":
      if (node.operator === "&&") {
        collectClassStrings(context, node.right, seen, out)
      } else {
        collectClassStrings(context, node.left, seen, out)
        collectClassStrings(context, node.right, seen, out)
      }
      return
    case "BinaryExpression":
      if (node.operator === "+") {
        collectClassStrings(context, node.left, seen, out)
        collectClassStrings(context, node.right, seen, out)
      }
      return
    case "CallExpression": {
      const callee = unwrap(node.callee)
      if (
        callee.type === "MemberExpression" &&
        !callee.computed &&
        callee.property.type === "Identifier" &&
        callee.property.name === "join"
      ) {
        collectClassStrings(context, callee.object, seen, out)
        return
      }
      if (callee.type === "Identifier" && CLASS_JOIN_HELPERS.has(callee.name)) {
        for (const arg of node.arguments) {
          if (arg.type !== "SpreadElement") collectClassStrings(context, arg, seen, out)
        }
      }
      return
    }
    case "Identifier": {
      const variable = variableOf(context, node)
      const def = variable?.defs.find((entry) => entry.type === "Variable")
      if (def?.type === "Variable" && def.node.init !== null) {
        collectClassStrings(context, def.node.init, seen, out)
        return
      }
      for (const entry of typedClassStrings(context, node, "classes")) {
        if (entry.text.length > 0) out.push(entry.text)
      }
      return
    }
    case "MemberExpression": {
      const localValue = resolveLocalMember(context, node)
      if (localValue !== null) {
        collectClassStrings(context, localValue, seen, out)
        return
      }
      for (const entry of typedClassStrings(context, node, "classes")) {
        if (entry.text.length > 0) out.push(entry.text)
      }
      return
    }
    default:
      return
  }
}

/** First Grammar component rendered directly inside `element`, or null when `element` wraps no Grammar component. */
const wrappedGrammarComponent = (context: Context, element: TSESTree.JSXElement): string | null => {
  for (const child of renderedChildren(element.children)) {
    if (child.type !== "JSXElement") continue
    const name = grammarName(context, child.openingElement)
    if (name !== null) return name
  }
  return null
}

/** No reaching into a Grammar component via arbitrary variants or overriding its size, scale, position or stacking. */
export const noComponentReach: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "No reaching into a Grammar component via Tailwind arbitrary variants (`[&_svg]`, `[&_*]`, `[&>*]`, `[&_[data-...]]`) on the component or its immediate wrapper, and no size, scale, position or stacking utilities (`size-*`, `w-*`, `h-*`, `aspect-*`, `scale-*`, `z-*`, `absolute`, `fixed`) on a Grammar component.",
    },
    schema: [],
    messages: {
      arbitraryVariant:
        "`{{token}}` reaches inside Grammar component `{{target}}` with a Tailwind arbitrary descendant/child variant. A Grammar component owns its internal DOM and styling; remove `{{token}}` and compose a Grammar prop or add the missing variant to Grammar first.",
      layoutOverride:
        "`{{token}}` overrides the size, scale, position or stacking of Grammar component `{{target}}` via `className`. A Grammar component owns its geometry and stacking; remove `{{token}}` and use a Grammar prop or layout container instead.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    return {
      JSXElement(element: TSESTree.JSXElement) {
        const opening = element.openingElement
        const directComponent = grammarName(context, opening)
        const target = directComponent ?? wrappedGrammarComponent(context, element)
        if (target === null) return

        const isGrammarComponent = directComponent !== null
        for (const attrName of ["className", "class"] as const) {
          const attr = attributeOf(opening, attrName)
          if (attr === undefined || attr.value === null) continue
          const texts: string[] = []
          collectClassStrings(context, attr.value, new Set<Node>(), texts)
          if (texts.length === 0) continue
          const { arbitraryVariant, layoutOverride } = findViolations(texts, isGrammarComponent)
          if (arbitraryVariant !== null) {
            context.report({
              node: attr as never,
              messageId: "arbitraryVariant",
              data: { token: arbitraryVariant, target },
            })
          }
          if (layoutOverride !== null) {
            context.report({
              node: attr as never,
              messageId: "layoutOverride",
              data: { token: layoutOverride, target },
            })
          }
        }
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = {
  "no-component-reach": noComponentReach,
}

defineFamilyRules(rules, "contexts/code/fe/ui.md#fe-ui-1-compose-the-selected-grammar-the-app-makes-no-visual-choice")

/** Every rule of this law is an error. */
export const recommended: Record<string, "error"> = Object.fromEntries(
  Object.keys(rules).map((name): [string, "error"] => [`starci-grammar/${name}`, "error"]),
)
