/**
 * The Grammar draws the loading state; an app only says that it is loading.
 *
 *   no-hand-skeleton           an app draws no skeleton by hand (the Grammar derives it from `isLoading`);
 *   no-placeholder-as-data     a `Text` or `Heading` in a loading region that prints a value takes `isLoading` itself.
 */
import type { TSESTree } from "@typescript-eslint/utils"
import { defineRule, type AnyContext, type Node } from "../../shared/rule.ts"
import { importOf, unwrap } from "../../shared/bindings.ts"
import type { Rule as EslintRule } from "eslint"
import { eslintRules } from "../../shared/eslint-boundary.ts"
import { exemptFragmentRules } from "../../shared/fragment.ts"
import { defineFamilyRules } from "../../lib/rule-contract.ts"

const pathOf = (context: AnyContext): string => context.filename.replaceAll("\\", "/")

const isApp = (context: AnyContext): boolean => /\/(?:components|features|hooks)\//.test(pathOf(context)) && !/\.(?:spec|test|stories)\.[cm]?tsx?$/.test(pathOf(context))

/** The identifier at the root of `a.b?.c()` style access, or null. */
const rootOf = (input: Node | null | undefined): TSESTree.Identifier | null => {
  let node = unwrap(input)
  while (node) {
    if (node.type === "Identifier") return node
    if (node.type === "MemberExpression") node = unwrap(node.object)
    else if (node.type === "CallExpression") node = unwrap(node.callee)
    else return null
  }
  return null
}

// -- no-hand-skeleton ---------------------------------------------------------------------------------------

const HAND_SKELETONS = new Set(["Skeleton", "ChatBubbleSkeletons", "MessageBubbleSkeletons"])

/** Published with the Grammar `isLoading` flag: the Grammar components draw their own loading structure. */
export const noHandSkeleton = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`fe-swr-default-array`: an app draws no skeleton by hand; the Grammar derives it from the ready structure." },
    schema: [],
    messages: {
      hand: "FE_HAND_SKELETON: `<{{name}}>` is a skeleton drawn by hand, so its shape is a guess the ready screen will not keep. Pass the loading flag to the Grammar component and let it derive the skeleton from the structure it draws.",
    },
  },
  create(context) {
    if (!isApp(context)) return {}
    return {
      JSXOpeningElement(node) {
        const name = node.name.type === "JSXIdentifier" ? node.name.name : null
        if (name !== null && HAND_SKELETONS.has(name)) context.report({ node, messageId: "hand", data: { name } })
      },
    }
  },
})

// -- no-placeholder-as-data ----------------------------------------------------------------------------------

/** The Grammar regions that tell what is inside them that the first load is still running. */
const LOADING_REGIONS = new Set(["Section", "PaneSection", "SurfaceCard", "Form"])
/** The two that keep their words while the region loads: copy is real, so a value says so itself. */
const KEEPS_WORDS = new Set(["Text", "Heading"])
/** An object of words: what is read from it is copy, known before any read. */
const COPY_NAME = /^(?:copy|text|texts|labels?|strings|messages|words)$|(?:Copy|Labels?|Strings|Messages)$/
const LOADING_TEST = /loading/i

const isGrammarElement = (context: AnyContext, opening: TSESTree.JSXOpeningElement, names: ReadonlySet<string>): boolean => {
  if (opening.name.type !== "JSXIdentifier") return false
  const imported = importOf(context, opening.name as unknown as TSESTree.Identifier)
  return imported !== null && /^@starci\/grammar(?:\/|$)/.test(imported.source) && names.has(imported.imported ?? opening.name.name)
}

/** Whether the element states `isLoading` itself, or a spread may bring it. */
const statesLoading = (opening: TSESTree.JSXOpeningElement): boolean =>
  opening.attributes.some((entry) => entry.type === "JSXSpreadAttribute" || (entry.name.type === "JSXIdentifier" && entry.name.name === "isLoading"))

/** The first field an expression prints that is a value of a read: `lead.name`, never `copy.title`, a prop or a `CONSTANT.key`. */
const printedValue = (input: Node | null | undefined): TSESTree.MemberExpression | null => {
  const node = unwrap(input)
  if (!node) return null
  switch (node.type) {
    case "MemberExpression": {
      if (node.computed) return null
      const root = rootOf(node)
      if (root === null || /^[A-Z]/.test(root.name) || COPY_NAME.test(root.name)) return null
      for (let part: Node | null = unwrap(node.object); part?.type === "MemberExpression"; part = unwrap(part.object)) {
        if (part.property.type === "Identifier" && COPY_NAME.test(part.property.name)) return null
      }
      return root.name === "props" && unwrap(node.object)?.type === "Identifier" ? null : node
    }
    case "TemplateLiteral":
      return node.expressions.map(printedValue).find((found) => found !== null) ?? null
    case "ConditionalExpression":
      return printedValue(node.consequent) ?? printedValue(node.alternate)
    case "LogicalExpression":
      return printedValue(node.right) ?? (node.operator === "&&" ? null : printedValue(node.left))
    default:
      return null
  }
}

/**
 * The region draws its own rows and slots as geometry, but a `Text` child keeps its words, because most of them are copy. A
 * value printed there is the placeholder read as real data. Only what the file states is judged: a Grammar region with
 * `isLoading`, and a Grammar `Text` or `Heading` among its CHILDREN (a prop such as `items` or `empty` is drawn by the region).
 */
export const noPlaceholderAsData = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`fe-swr-default-array`: a value printed by a Text or Heading in a loading region takes the region's isLoading." },
    schema: [],
    messages: {
      value: "FE_PLACEHOLDER_AS_DATA: `{{value}}` is a value, and this `<{{name}}>` keeps its words while the region loads, so the reader takes the placeholder for real data. Pass the same flag, `<{{name}} isLoading={isLoading}>`, or give the value to a component that hides it (`DescriptionList`, a list row, a figure).",
    },
  },
  create(context) {
    if (!isApp(context)) return {}
    return {
      JSXElement(node) {
        const opening = node.openingElement
        if (!isGrammarElement(context, opening, KEEPS_WORDS) || statesLoading(opening)) return
        let value: TSESTree.MemberExpression | null = null
        for (const child of node.children) if (child.type === "JSXExpressionContainer") value ??= printedValue(child.expression)
        if (value === null) return
        for (let current: Node | undefined = node.parent; current; current = current.parent) {
          // a prop of a component: that component draws it
          if (current.type === "JSXAttribute") return
          // drawn only when a loading flag says so
          if ((current.type === "ConditionalExpression" || current.type === "LogicalExpression") && LOADING_TEST.test(context.sourceCode.getText(current.type === "LogicalExpression" ? current.left : current.test))) return
          if (current.type !== "JSXElement" || !isGrammarElement(context, current.openingElement, LOADING_REGIONS)) continue
          const flag = current.openingElement.attributes.find((entry) => entry.type === "JSXAttribute" && entry.name.type === "JSXIdentifier" && entry.name.name === "isLoading")
          if (flag?.type !== "JSXAttribute") continue
          if (flag.value?.type === "JSXExpressionContainer" && flag.value.expression.type === "Literal" && flag.value.expression.value === false) return
          context.report({ node, messageId: "value", data: { name: opening.name.type === "JSXIdentifier" ? opening.name.name : "Text", value: context.sourceCode.getText(value) } })
          return
        }
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Readonly<Record<string, EslintRule.RuleModule>> = defineFamilyRules(eslintRules(exemptFragmentRules({
  "no-hand-skeleton": noHandSkeleton,
  "no-placeholder-as-data": noPlaceholderAsData,
})), "contexts/code/fe.md")
