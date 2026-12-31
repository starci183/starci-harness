/**
 * A loading state is told from what the page knows about its own reads.
 *
 *   no-validating-as-loading   a background refresh (`isValidating`) drives no loading flag and no status;
 *   no-placeholder-object      a `*Placeholder` object is no stand-in for the ready tree: the tree itself takes `isLoading`.
 */
import type { TSESTree } from "@typescript-eslint/utils"
import { defineRule, type AnyContext, type Node, type Recommended, type Rules } from "../lib/rule.ts"
import { patternPath, someValue, unwrap, variableOf } from "../lib/bindings.ts"
import { exemptFragmentRules } from "../lib/fragment.ts"

const pathOf = (context: AnyContext): string => context.filename.replaceAll("\\", "/")

const isApp = (context: AnyContext): boolean => /\/(?:components|features|hooks)\//.test(pathOf(context)) && !/\.(?:spec|test|stories)\.[cm]?tsx?$/.test(pathOf(context))

const nameOfKey = (key: Node): string | null => (key.type === "Identifier" ? key.name : key.type === "Literal" && typeof key.value === "string" ? key.value : null)

// -- no-validating-as-loading -------------------------------------------------------------------------------

const LOADING_NAME = /^(?:isLoading|loading|isPending|status)$/

const mentionsValidating = (context: AnyContext, input: Node): boolean => someValue(context, input, node => {
    if (node.type === "MemberExpression") return (!node.computed || node.property.type === "Literal") && nameOfKey(node.property) === "isValidating"
    if (node.type !== "Identifier") return false
    const definition = variableOf(context, node)?.defs.find(def => def.type === "Variable")?.node
    if (definition?.type === "VariableDeclarator" && definition.id.type === "ObjectPattern") return patternPath(definition.id, node.name)?.at(-1) === "isValidating"
    return node.name === "isValidating"
})

const noValidatingAsLoading = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`fe-swr-default-array`: a background refresh never drives a loading flag or a status." },
    schema: [],
    messages: {
      validating: "FE_VALIDATING_AS_LOADING: `isValidating` is a background refresh, and it drives `{{name}}`, so the screen returns to its skeleton while the content it already has is being revalidated. A skeleton is `isLoading` (no data yet) alone; a refresh keeps the content.",
    },
  },
  create(context) {
    if (!isApp(context)) return {}
    return {
      Property(node) {
        const key = nameOfKey(node.key)
        if (key === null || !LOADING_NAME.test(key) || node.parent.type === "ObjectPattern") return
        if (mentionsValidating(context, node.value)) context.report({ node, messageId: "validating", data: { name: key } })
      },
      VariableDeclarator(node) {
        if (node.id.type !== "Identifier" || !LOADING_NAME.test(node.id.name) || !node.init) return
        if (mentionsValidating(context, node.init)) context.report({ node, messageId: "validating", data: { name: node.id.name } })
      },
    }
  },
})

// -- no-placeholder-object ----------------------------------------------------------------------------------

const PLACEHOLDER = /Placeholder$/

const hasEmptyArray = (node: TSESTree.ObjectExpression): boolean =>
  node.properties.some((property) => property.type === "Property" && ((property.value.type === "ArrayExpression" && property.value.elements.length === 0)))

const noPlaceholderObject = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`fe-swr-default-array`: a loading placeholder is not the ready data with its lists emptied." },
    schema: [],
    messages: {
      placeholder: "FE_PLACEHOLDER_OBJECT: `{{name}}` is the ready tree with its data stripped to `[]`: a second description of the real shape that drifts from it (a missing chip, a different row count). Let the component rest as itself with a loading flag.",
    },
  },
  create(context) {
    if (!isApp(context)) return {}
    return {
      Property(node) {
        const key = nameOfKey(node.key)
        if (key === null || !PLACEHOLDER.test(key) || node.parent.type === "ObjectPattern") return
        const value = unwrap(node.value as Node)
        if (value?.type === "ObjectExpression" && hasEmptyArray(value)) context.report({ node, messageId: "placeholder", data: { name: key } })
      },
      VariableDeclarator(node) {
        if (node.id.type !== "Identifier" || !PLACEHOLDER.test(node.id.name)) return
        const init = unwrap(node.init)
        if (init?.type === "ObjectExpression" && hasEmptyArray(init)) context.report({ node, messageId: "placeholder", data: { name: node.id.name } })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules = exemptFragmentRules({
  "no-validating-as-loading": noValidatingAsLoading,
  "no-placeholder-object": noPlaceholderObject,
} satisfies Rules)

/**
 * The level this law asks for: every rule at error. `no-hand-skeleton` joined when the Grammar took the loading shape (`isLoading` on
 * Section, the cards, ListBox, Timeline, DataTable, MessageBubble and PaneSection, with the `error` slot).
 */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error" as const]))
