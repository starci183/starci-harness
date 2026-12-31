/**
 * `no-validating-as-loading`: a skeleton stands for data that is not there yet (`isLoading`). The other right way, a skeleton on every read, is not ours: a
 * background refresh (`isValidating`) keeps the content on the screen.
 */
import { defineRule, type AnyContext, type Node, type Recommended, type Rules } from "../lib/rule.ts"
import { patternPath, someValue, variableOf } from "../lib/bindings.ts"
import { exemptFragmentRules } from "../lib/fragment.ts"

const pathOf = (context: AnyContext): string => context.filename.replaceAll("\\", "/")

const isApp = (context: AnyContext): boolean => /\/(?:components|features|hooks)\//.test(pathOf(context)) && !/\.(?:spec|test|stories)\.[cm]?tsx?$/.test(pathOf(context))

const nameOfKey = (key: Node): string | null => (key.type === "Identifier" ? key.name : key.type === "Literal" && typeof key.value === "string" ? key.value : null)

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

/** The rules this law contributes to the plugin. */
export const rules = exemptFragmentRules({
  "no-validating-as-loading": noValidatingAsLoading,
} satisfies Rules)

/** Every rule is an error. */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error" as const]))
