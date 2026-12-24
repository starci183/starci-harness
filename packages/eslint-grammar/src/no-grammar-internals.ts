/**
 * No Grammar or HeroUI internals anywhere in app TS/TSX — including inside `<Fragment>` bodies.
 *
 * App code composes Grammar components through their public props and exported helpers. Reaching into Grammar's
 * private class names (`.starci-core-*`, `.starci-*` except sanctioned `starci-type-*`, `.grammar-*`, `.offset-pop-*`,
 * `.heroui-*`), DOM stamp attributes (`data-component`, `data-grammar-*`, `data-starci-*`, `data-slot`), or private
 * CSS custom properties (`--grammar-*`, `--starci-core-*`, `--offset-pop-*`) couples the app to internal DOM and CSS
 * structure that Grammar owns and may change.
 *
 * Unlike composition rules, this integrity rule is NOT exempted inside `<Fragment reason="...">` subtrees: even a
 * Fragment region never targets Grammar internals or forges Grammar markup.
 */
import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { GRAMMAR_CLASS_NAMESPACES, GRAMMAR_STAMP_ATTRIBUTES, GRAMMAR_TOKEN_PREFIXES } from "./families.ts"
import { defineFamilyRules, defineRule } from "./lib/rule-contract.ts"
import { isProductSource } from "./shared/scope.ts"

/** DOM query methods whose first argument is a CSS selector or class name. */
const DOM_QUERY_METHODS: ReadonlySet<string> = new Set([
  "querySelector",
  "querySelectorAll",
  "closest",
  "matches",
  "getElementsByClassName",
])

/**
 * Class namespaces owned by Grammar or HeroUI.
 * `starci-type-*` is Grammar's public typography utility family and is excluded from the `starci-*` internal match.
 */
const NAMESPACE_STEM = `(?:starci-(?!type-)[a-z0-9-]+|(?:${GRAMMAR_CLASS_NAMESPACES.filter((n) => n !== "starci").join("|")}|heroui)-[a-z0-9-]+)`

/** Any internal class name inside an explicit `className` attribute or DOM query selector. */
const CLASS_OR_QUERY_INTERNAL = new RegExp(`(?<![a-zA-Z0-9-])\\.?${NAMESPACE_STEM}\\b`)

/** A CSS class selector (`.starci-core-*`, `.grammar-*`, `.offset-pop-*`, `.heroui-*`) in any runtime string (constants, Tailwind arbitrary variants, etc.). */
const DOTTED_INTERNAL_CLASS = new RegExp(`(?<![a-zA-Z0-9-])\\.${NAMESPACE_STEM}\\b`)

/** Unambiguous bare internal class names in constants or HTML clone strings (never collides with domain words like `grammar-topic`). */
const BARE_INTERNAL_CLASS =
  /(?<![a-zA-Z0-9-])(?:starci-core-[a-z0-9-]+|starci-step-[a-z0-9-]+|starci-graph(?:-[a-z0-9-]+)?|starci-ai-chat(?:-[a-z0-9-]+)?|starci-markdown(?:-[a-z0-9-]+)?|grammar-common-[a-z0-9-]+|offset-pop-[a-z0-9-]+|heroui-[a-z0-9-]+)\b/

/** Attribute selectors targeting Grammar or HeroUI DOM stamps (`[data-component]`, `[data-grammar-*]`, `[data-starci-*]`, `[data-slot]`). */
const INTERNAL_STAMP_SELECTOR = new RegExp(
  String.raw`\[\s*(?:data-component|${GRAMMAR_STAMP_ATTRIBUTES.map((a) => `${a}(?:-[a-z0-9-]+)?`).join("|")})\b`,
  "i",
)

/** True when a JSX attribute name is a Grammar or HeroUI DOM stamp. */
const isGrammarStampAttr = (name: string): boolean => {
  if (name === "data-component") return true
  return GRAMMAR_STAMP_ATTRIBUTES.some((stem) => name === stem || name.startsWith(`${stem}-`))
}

/** True for `<GrammarRoot data-grammar-family="..." />`, which is `GrammarRoot`'s sanctioned public prop. */
const isGrammarRootFamilyProp = (attr: TSESTree.JSXAttribute): boolean => {
  if (attr.name.type !== "JSXIdentifier" || attr.name.name !== "data-grammar-family") return false
  const opening = attr.parent
  if (opening.type !== "JSXOpeningElement") return false
  const tag = opening.name
  if (tag.type === "JSXIdentifier") return tag.name === "GrammarRoot"
  if (tag.type === "JSXMemberExpression" && tag.property.type === "JSXIdentifier") return tag.property.name === "GrammarRoot"
  return false
}

/** True when a string literal is a module specifier (`import`, `export ... from`, dynamic `import()`). */
const isModuleSource = (node: TSESTree.Node): boolean => {
  const parent = node.parent
  if (parent === undefined) return false
  if (parent.type === "ImportDeclaration" && parent.source === node) return true
  if (parent.type === "ExportNamedDeclaration" && parent.source === node) return true
  if (parent.type === "ExportAllDeclaration" && parent.source === node) return true
  if (parent.type === "ImportExpression" && parent.source === node) return true
  if (parent.type === "TSExternalModuleReference" && parent.expression === node) return true
  return false
}

/** True when a node sits inside a TypeScript type position (not a runtime expression). */
const isTypePosition = (node: TSESTree.Node): boolean => {
  for (let current: TSESTree.Node = node; current.parent !== undefined; current = current.parent) {
    const parent = current.parent
    if (parent.type === "Program") return false
    if (
      (parent.type === "TSAsExpression" || parent.type === "TSSatisfiesExpression" || parent.type === "TSTypeAssertion") &&
      parent.typeAnnotation === current
    ) {
      return true
    }
    if (
      parent.type === "TSTypeAnnotation" ||
      parent.type === "TSTypeAliasDeclaration" ||
      parent.type === "TSInterfaceDeclaration" ||
      parent.type === "TSTypeParameterInstantiation" ||
      parent.type === "TSTypeQuery" ||
      parent.type === "TSDeclareFunction"
    ) {
      return true
    }
  }
  return false
}

/** Static string text of a literal or expression-free template literal; null otherwise. */
const staticString = (node: TSESTree.Node | null | undefined): string | null => {
  if (node === null || node === undefined) return null
  if (node.type === "Literal" && typeof node.value === "string") return node.value
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) return node.quasis[0]?.value.cooked ?? node.quasis[0]?.value.raw ?? ""
  return null
}

/** True when a custom property name belongs to a private Grammar token namespace. */
const isPrivateGrammarToken = (name: string): boolean => GRAMMAR_TOKEN_PREFIXES.some((prefix) => name.startsWith(prefix))

/** First Grammar/HeroUI internal match inside a `className` attribute or DOM query selector, or null. */
const matchClassOrQuery = (text: string): string | null =>
  CLASS_OR_QUERY_INTERNAL.exec(text)?.[0] ?? INTERNAL_STAMP_SELECTOR.exec(text)?.[0] ?? null

/** First Grammar/HeroUI internal match inside a general runtime string (constants, Tailwind arbitrary variants, HTML clones), or null. */
const matchGeneralString = (text: string): string | null =>
  DOTTED_INTERNAL_CLASS.exec(text)?.[0] ?? INTERNAL_STAMP_SELECTOR.exec(text)?.[0] ?? BARE_INTERNAL_CLASS.exec(text)?.[0] ?? null

/** Collect every string `Literal` and `TemplateElement` under a subtree. */
const collectStrings = (
  visitorKeys: Readonly<Record<string, readonly string[] | undefined>>,
  root: TSESTree.Node,
): readonly { readonly node: TSESTree.Node; readonly text: string }[] => {
  const found: { readonly node: TSESTree.Node; readonly text: string }[] = []
  const visit = (node: TSESTree.Node): void => {
    if (node.type === "Literal" && typeof node.value === "string") {
      found.push({ node, text: node.value })
      return
    }
    if (node.type === "TemplateElement") {
      found.push({ node, text: node.value.cooked ?? node.value.raw })
      return
    }
    for (const key of visitorKeys[node.type] ?? []) {
      const child: unknown = Reflect.get(node, key)
      if (Array.isArray(child)) {
        for (const item of child) {
          if (typeof item === "object" && item !== null && "type" in item) visit(item as TSESTree.Node)
        }
      } else if (typeof child === "object" && child !== null && "type" in child) {
        visit(child as TSESTree.Node)
      }
    }
  }
  visit(root)
  return found
}

/** Method name of a call expression's callee (`foo(...)` -> `foo`, `el.querySelector(...)` -> `querySelector`), or null. */
const callMethodName = (callee: TSESTree.Expression): string | null => {
  if (callee.type === "Identifier") return callee.name
  if (callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier") return callee.property.name
  return null
}

/** No references to Grammar or HeroUI internal classes, DOM stamps or private custom properties anywhere in app TS/TSX. */
export const noGrammarInternals: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "App code never targets Grammar or HeroUI internal classes, DOM stamp attributes or private custom properties — including inside `<Fragment>` bodies.",
    },
    schema: [],
    messages: {
      selector:
        "`{{token}}` reaches into Grammar or HeroUI internals. App code never targets `.starci-*`, `.grammar-*`, `.offset-pop-*`, `.heroui-*`, `[data-component]`, `[data-grammar-*]`, `[data-starci-*]` or `[data-slot]` — inside or outside `<Fragment>`. Compose Grammar props or exported helpers (such as `overlayRootOf`) instead.",
      stamp:
        "`{{attr}}` is a Grammar or HeroUI DOM stamp attribute. App code never stamps `data-component`, `data-grammar-*`, `data-starci-*` or `data-slot` onto elements — inside or outside `<Fragment>`. Compose the Grammar component instead of forging its markup.",
      token:
        "`{{token}}` is a private Grammar custom property. App code never writes `--grammar-*`, `--starci-core-*` or `--offset-pop-*` in `style` objects or `setProperty` calls — inside or outside `<Fragment>`. Theme through HeroUI tokens in `brand.css` and compose through Grammar props.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    const visitorKeys = context.sourceCode.visitorKeys
    const reported = new Set<TSESTree.Node>()

    const reportSelector = (node: TSESTree.Node, token: string): void => {
      if (reported.has(node)) return
      reported.add(node)
      context.report({ node: node as never, messageId: "selector", data: { token } })
    }

    const reportToken = (node: TSESTree.Node, token: string): void => {
      if (reported.has(node)) return
      reported.add(node)
      context.report({ node: node as never, messageId: "token", data: { token } })
    }

    return {
      JSXAttribute(node: TSESTree.JSXAttribute) {
        if (node.name.type !== "JSXIdentifier") return
        const attrName = node.name.name
        if (isGrammarStampAttr(attrName)) {
          if (!isGrammarRootFamilyProp(node)) {
            context.report({ node: node as never, messageId: "stamp", data: { attr: attrName } })
          }
          return
        }
        if ((attrName === "className" || attrName === "class") && node.value !== null) {
          for (const entry of collectStrings(visitorKeys, node.value)) {
            const hit = matchClassOrQuery(entry.text)
            if (hit !== null) reportSelector(entry.node, hit)
          }
        }
      },

      CallExpression(node: TSESTree.CallExpression) {
        const method = callMethodName(node.callee)
        if (method === null) return
        const firstArg = node.arguments[0]
        if (firstArg === undefined || firstArg.type === "SpreadElement") return
        if (DOM_QUERY_METHODS.has(method)) {
          for (const entry of collectStrings(visitorKeys, firstArg)) {
            const hit = matchClassOrQuery(entry.text)
            if (hit !== null) reportSelector(entry.node, hit)
          }
          return
        }
        if (method === "setProperty") {
          const prop = staticString(firstArg)
          if (prop !== null && isPrivateGrammarToken(prop)) reportToken(firstArg, prop)
        }
      },

      Property(node: TSESTree.Property) {
        if (node.parent.type !== "ObjectExpression" || isTypePosition(node)) return
        const key = staticString(node.key)
        if (key !== null && isPrivateGrammarToken(key)) reportToken(node.key, key)
      },

      Literal(node: TSESTree.Literal) {
        if (typeof node.value !== "string" || reported.has(node) || isModuleSource(node) || isTypePosition(node)) return
        const hit = matchGeneralString(node.value)
        if (hit !== null) reportSelector(node, hit)
      },

      TemplateElement(node: TSESTree.TemplateElement) {
        if (reported.has(node) || isTypePosition(node)) return
        const text = node.value.cooked ?? node.value.raw
        const hit = matchGeneralString(text)
        if (hit !== null) reportSelector(node, hit)
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = {
  "no-grammar-internals": noGrammarInternals,
}

defineFamilyRules(rules, "contexts/code/fe/ui.md#fe-ui-1-compose-the-selected-grammar-the-app-makes-no-visual-choice")

/** Every rule is an error. */
export const recommended: Record<string, "error"> = Object.fromEntries(
  Object.keys(rules).map((name): [string, "error"] => [`starci-grammar/${name}`, "error"]),
)
