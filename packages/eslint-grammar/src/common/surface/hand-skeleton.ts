/**
 * The Grammar draws the loading state; an app only says that it is loading: `no-hand-skeleton`, an app draws no skeleton by hand (the Grammar derives it
 * from `isLoading`).
 *
 * WHAT IT LEAVES ALONE. The fallback of a `Suspense` (`starci-fe/no-null-suspense-fallback` asks for that markup), and a skeleton inside a branch on a status
 * flag in the drawing half of a block: the branch is `starci-fe/region-reads-through-slot`'s finding, and it goes with it.
 */
import type { TSESTree } from "@typescript-eslint/utils"
import { defineRule, type AnyContext, type Node } from "../../shared/rule.ts"
import { inSplitTier } from "../../shared/drawing-scope.ts"
import { kindOfFile, roleOfFile } from "../../shared/scope.ts"
import { statusFlagOf } from "../../shared/status-flag.ts"
import type { Rule as EslintRule } from "eslint"
import { eslintRules } from "../../shared/eslint-boundary.ts"
import { exemptFragmentRules } from "../../shared/fragment.ts"

const pathOf = (context: AnyContext): string => context.filename.replaceAll("\\", "/")

const isApp = (context: AnyContext): boolean => /\/(?:components|features|hooks)\//.test(pathOf(context)) && !/\.(?:spec|test|stories)\.[cm]?tsx?$/.test(pathOf(context))

// -- no-hand-skeleton ---------------------------------------------------------------------------------------

const HAND_SKELETONS = new Set(["Skeleton", "ChatBubbleSkeletons", "MessageBubbleSkeletons"])

const isSuspense = (opening: TSESTree.JSXOpeningElement): boolean =>
  (opening.name.type === "JSXIdentifier" && opening.name.name === "Suspense") || (opening.name.type === "JSXMemberExpression" && opening.name.property.name === "Suspense")

/** Whether the node stands in the `fallback` of a `Suspense`. */
const inSuspenseFallback = (node: Node): boolean => {
  for (let current: Node | undefined = node.parent; current; current = current.parent) {
    if (current.type === "JSXAttribute" && current.name.name === "fallback" && isSuspense(current.parent)) return true
  }
  return false
}

/** Whether the node is drawn by a branch `region-reads-through-slot` reports: a status flag tested in the drawing half of a block. */
const inReportedBranch = (context: AnyContext, node: Node): boolean => {
  for (let child: Node = node, current: Node | undefined = node.parent; current; child = current, current = current.parent) {
    const test = current.type === "ConditionalExpression" || current.type === "IfStatement" ? (child === current.test ? null : current.test)
      : current.type === "LogicalExpression" && current.operator === "&&" && current.parent.type === "JSXExpressionContainer" && child === current.right ? current.left : null
    if (test !== null && statusFlagOf(test) !== null) return inSplitTier(context) && roleOfFile(context) === "drawing" && kindOfFile(context) === "blocks"
  }
  return false
}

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
        if (name === null || !HAND_SKELETONS.has(name) || inSuspenseFallback(node) || inReportedBranch(context, node)) return
        context.report({ node, messageId: "hand", data: { name } })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Readonly<Record<string, EslintRule.RuleModule>> = eslintRules(exemptFragmentRules({
  "no-hand-skeleton": noHandSkeleton,
}))
