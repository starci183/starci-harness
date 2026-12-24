/**
 * Enforce Grammar's closed theme contract in app TS/TSX — including inside `<Fragment>` bodies (`A16-THEME-LOCK`):
 *
 * 1. `<BrandTheme>` (or `<ns.BrandTheme>`) accepts ONLY `accent`, `scope`, and `mode` (plus React `key` and `children`).
 *    Retired surface props (`sectionDividers`, `scheduleToday`, `fieldRingTone`, `fieldRingWeight`, `controlPlate`,
 *    `quoteSurface`, `quoteEdge`), `className`, `style`, any other prop, and JSX spread attributes (`{...props}`) are refused.
 * 2. No app TSX `style={{ "--...": ... }}` or `.style.setProperty("--...", ...)` may write ANY Grammar-owned `--*`
 *    custom property (neither public theme-contract tokens like `--accent`, `--surface`, `--radius` nor private
 *    `--starci-core-*`, `--grammar-*`, `--offset-pop-*` tokens). Apps theme strictly in `theme.css` / `brand.css`
 *    and via `<BrandTheme accent scope mode />`.
 */
import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { GRAMMAR_TOKEN_PREFIXES } from "./families.ts"
import { defineFamilyRules, defineRule } from "./lib/rule-contract.ts"
import { isProductSource } from "./shared/scope.ts"

/** The only JSX attributes `<BrandTheme>` accepts (plus React `key` and `children`). */
const ALLOWED_BRAND_THEME_PROPS: ReadonlySet<string> = new Set([
  "accent",
  "scope",
  "mode",
  "key",
  "children",
])

/**
 * Exact public Grammar / HeroUI theme-contract tokens (matching `@starci/stylelint-canon`'s `DECLARED` + `VENDOR` +
 * `APP_BRAND_TOKENS`). App-local custom properties (`--row-index`, `--nivo-*`, etc.) are not in this set.
 */
const PUBLIC_GRAMMAR_TOKENS: ReadonlySet<string> = new Set([
  "--accent",
  "--accent-border",
  "--accent-foreground",
  "--accent-hover",
  "--accent-soft",
  "--accent-soft-foreground",
  "--accent-soft-hover",
  "--avatar-size",
  "--backdrop",
  "--background",
  "--background-inverse",
  "--background-secondary",
  "--background-tertiary",
  "--black",
  "--border",
  "--border-secondary",
  "--border-tertiary",
  "--border-width",
  "--button-bg",
  "--button-bg-hover",
  "--button-bg-pressed",
  "--button-fg",
  "--code-surface",
  "--cursor-disabled",
  "--cursor-interactive",
  "--danger",
  "--danger-border",
  "--danger-foreground",
  "--danger-hover",
  "--danger-soft",
  "--danger-soft-foreground",
  "--danger-soft-hover",
  "--default",
  "--default-border",
  "--default-foreground",
  "--default-hover",
  "--default-soft",
  "--default-soft-foreground",
  "--default-soft-hover",
  "--disabled-opacity",
  "--eclipse",
  "--field-background",
  "--field-border",
  "--field-border-focus",
  "--field-border-hover",
  "--field-border-width",
  "--field-focus",
  "--field-foreground",
  "--field-hover",
  "--field-placeholder",
  "--field-radius",
  "--field-shadow",
  "--focus",
  "--font-mono",
  "--font-sans",
  "--foreground",
  "--info",
  "--info-border",
  "--info-foreground",
  "--info-soft",
  "--info-soft-foreground",
  "--info-soft-hover",
  "--informative",
  "--informative-foreground",
  "--informative-soft",
  "--informative-soft-foreground",
  "--link",
  "--meter-fill",
  "--muted",
  "--muted-surface",
  "--overlay",
  "--overlay-foreground",
  "--overlay-shadow",
  "--pagination-link-bg",
  "--pagination-link-bg-hover",
  "--pagination-link-bg-pressed",
  "--progress-bar-fill",
  "--radius",
  "--ring-offset-width",
  "--scrollbar",
  "--scrollbar-color",
  "--scrollbar-gutter",
  "--scrollbar-thumb",
  "--scrollbar-track",
  "--scrollbar-width",
  "--segment",
  "--segment-foreground",
  "--separator",
  "--separator-secondary",
  "--separator-tertiary",
  "--skeleton-animation",
  "--snow",
  "--spacing",
  "--success",
  "--success-border",
  "--success-foreground",
  "--success-hover",
  "--success-soft",
  "--success-soft-foreground",
  "--success-soft-hover",
  "--surface",
  "--surface-foreground",
  "--surface-hover",
  "--surface-secondary",
  "--surface-secondary-foreground",
  "--surface-shadow",
  "--surface-tertiary",
  "--surface-tertiary-foreground",
  "--terminal-background",
  "--terminal-foreground",
  "--terminal-title-foreground",
  "--tooltip-close-delay",
  "--tooltip-delay",
  "--warning",
  "--warning-border",
  "--warning-foreground",
  "--warning-hover",
  "--warning-soft",
  "--warning-soft-foreground",
  "--warning-soft-hover",
  "--white",
  "--z-index-overlay",
  "--z-index-toast",
])

/** True when `name` is any Grammar-owned CSS custom property (public theme-contract token, `--info*`, `--starci-*`, or private family prefix). */
const isGrammarOwnedToken = (name: string): boolean => {
  if (!name.startsWith("--")) return false
  if (PUBLIC_GRAMMAR_TOKENS.has(name)) return true
  if (GRAMMAR_TOKEN_PREFIXES.some((prefix) => name.startsWith(prefix))) return true
  if (name.startsWith("--starci-")) return true
  if (/^--info(?:-[\w-]+)?$/.test(name)) return true
  return false
}

/** Static string text of a literal or expression-free template literal; null otherwise. */
const staticString = (node: TSESTree.Node | null | undefined): string | null => {
  if (node === null || node === undefined) return null
  if (node.type === "Literal" && typeof node.value === "string") return node.value
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) return node.quasis[0]?.value.cooked ?? node.quasis[0]?.value.raw ?? ""
  return null
}

/** True when a JSX opening element renders `BrandTheme` or `<ns.BrandTheme>`. */
const isBrandThemeOpening = (node: TSESTree.JSXOpeningElement): boolean => {
  if (node.name.type === "JSXIdentifier") return node.name.name === "BrandTheme"
  if (node.name.type === "JSXMemberExpression" && node.name.property.type === "JSXIdentifier") {
    return node.name.property.name === "BrandTheme"
  }
  return false
}

/** True when a CallExpression callee is `<expr>.style.setProperty` (including optional chaining). */
const isStyleSetProperty = (callee: TSESTree.Expression): boolean => {
  const unwrapped = callee.type === "ChainExpression" ? callee.expression : callee
  if (unwrapped.type !== "MemberExpression" || unwrapped.computed || unwrapped.property.type !== "Identifier") return false
  if (unwrapped.property.name !== "setProperty") return false
  const target = unwrapped.object.type === "ChainExpression" ? unwrapped.object.expression : unwrapped.object
  if (target.type === "Identifier") return target.name === "style"
  if (target.type === "MemberExpression" && !target.computed && target.property.type === "Identifier") {
    return target.property.name === "style"
  }
  return false
}

/** Collect every `ObjectExpression` reachable as a value of a JSX `style={...}` expression (unwrapping TS assertions & ternaries). */
const styleObjectsIn = (expr: TSESTree.Expression): TSESTree.ObjectExpression[] => {
  if (expr.type === "ObjectExpression") return [expr]
  if (expr.type === "TSAsExpression" || expr.type === "TSSatisfiesExpression" || expr.type === "TSTypeAssertion" || expr.type === "TSNonNullExpression") {
    return styleObjectsIn(expr.expression)
  }
  if (expr.type === "ConditionalExpression") {
    return [...styleObjectsIn(expr.consequent), ...styleObjectsIn(expr.alternate)]
  }
  if (expr.type === "LogicalExpression") {
    return [...styleObjectsIn(expr.left), ...styleObjectsIn(expr.right)]
  }
  return []
}

/** Closed `<BrandTheme>` prop contract and no Grammar-owned `--*` writes in TSX `style` / `.style.setProperty`. */
export const brandThemeProps: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "`BrandTheme` accepts only `accent`, `scope`, and `mode` (no spread props), and app TSX never writes Grammar-owned `--*` custom properties via `style={{ ... }}` or `.style.setProperty(...)`.",
    },
    schema: [],
    messages: {
      forbiddenProp:
        "`{{prop}}` is not part of `BrandTheme`'s public contract. `BrandTheme` accepts only `accent`, `scope`, and `mode` (plus `key` and `children`).",
      spreadProp:
        "`BrandTheme` does not accept JSX spread attributes (`{...props}`). Pass only explicit `accent`, `scope`, and `mode` props.",
      grammarToken:
        "`{{token}}` is a Grammar-owned custom property and cannot be written from app TSX (`style` or `.style.setProperty`). Theme only in `theme.css` / `brand.css` or through `<BrandTheme accent scope mode />`.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}

    return {
      JSXOpeningElement(node: TSESTree.JSXOpeningElement) {
        if (!isBrandThemeOpening(node)) return
        for (const attr of node.attributes) {
          if (attr.type === "JSXSpreadAttribute") {
            context.report({ node: attr as never, messageId: "spreadProp" })
            continue
          }
          if (attr.name.type !== "JSXIdentifier") {
            context.report({ node: attr as never, messageId: "forbiddenProp", data: { prop: `${attr.name.namespace.name}:${attr.name.name.name}` } })
            continue
          }
          const name = attr.name.name
          if (!ALLOWED_BRAND_THEME_PROPS.has(name)) {
            context.report({ node: attr as never, messageId: "forbiddenProp", data: { prop: name } })
          }
        }
      },

      JSXAttribute(node: TSESTree.JSXAttribute) {
        if (node.name.type !== "JSXIdentifier" || node.name.name !== "style") return
        if (node.value === null || node.value.type !== "JSXExpressionContainer") return
        if (node.value.expression.type === "JSXEmptyExpression") return
        for (const obj of styleObjectsIn(node.value.expression)) {
          for (const prop of obj.properties) {
            if (prop.type !== "Property") continue
            const key = staticString(prop.key)
            if (key !== null && isGrammarOwnedToken(key)) {
              context.report({ node: prop.key as never, messageId: "grammarToken", data: { token: key } })
            }
          }
        }
      },

      CallExpression(node: TSESTree.CallExpression) {
        if (!isStyleSetProperty(node.callee)) return
        const firstArg = node.arguments[0]
        if (firstArg === undefined || firstArg.type === "SpreadElement") return
        const prop = staticString(firstArg)
        if (prop !== null && isGrammarOwnedToken(prop)) {
          context.report({ node: firstArg as never, messageId: "grammarToken", data: { token: prop } })
        }
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = {
  "brand-theme-props": brandThemeProps,
}

defineFamilyRules(rules, "contexts/code/fe/ui.md#fe-ui-1-compose-the-selected-grammar-the-app-makes-no-visual-choice")

/** Every rule is an error. */
export const recommended: Record<string, "error"> = Object.fromEntries(
  Object.keys(rules).map((name): [string, "error"] => [`starci-grammar/${name}`, "error"]),
)
