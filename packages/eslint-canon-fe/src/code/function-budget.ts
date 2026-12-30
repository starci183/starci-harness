/**
 * `function-budget` HFS_FUNCTION_BUDGET: the common line budget measures logic, leaving direct field projections intact.
 *
 * Count the physical span of the body, including braces, comments, blank lines and nested functions.
 * Signatures and parameters are outside the body. An expression arrow has an expression body and
 * counts the expression and its wrapping parentheses, including comments and blanks inside them.
 */
import { isFieldProjection } from "@starci/hfs/runtime/scripts/hfs/function-budget.mjs"
import type { TSESTree } from "@typescript-eslint/utils"
import { defineRule, type Recommended, type Rules } from "../lib/rule.ts"
import { hfsOf } from "../lib/hfs.ts"

/** Functions, methods, constructors, accessors and callbacks all receive the same body budget. */
export const functionLineBudget = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A function body stays within ruleParams.functionLines, counting comments and blank lines." },
    schema: [],
    messages: {
      lines: "HFS_FUNCTION_BUDGET: this function body has {{lines}} lines; the budget is {{max}}. Split the work into functions with one responsibility each.",
    },
  },
  create(context) {
    // A manifest without `ruleParams.functionLines` gets the cap of 80 lines.
    const max = hfsOf(context).ruleParams.functionLines ?? 80
    if (!Number.isInteger(max) || max < 1) throw new RangeError("ruleParams.functionLines must be a positive integer")
    const source = context.sourceCode
    const check = (node: TSESTree.FunctionDeclaration | TSESTree.FunctionExpression | TSESTree.ArrowFunctionExpression): void => {
      if (!node.body) return
      let start = node.body.loc.start.line
      let end = node.body.loc.end.line
      if (node.type === "ArrowFunctionExpression" && node.body.type !== "BlockStatement") {
        const arrow = source.getTokenBefore(node.body, { filter: (token) => token.value === "=>" })
        if (arrow === null) throw new TypeError("an expression arrow has no => token")
        const after = source.getTokenAfter(arrow, { includeComments: true })
        if (after === null) throw new TypeError("an arrow token has nothing after it")
        start = after.loc.start.line
        end = node.loc.end.line
      }
      const lines = end - start + 1
      if (lines <= max) return
      const body = node.body
      const statement = body.type === "BlockStatement" && body.body.length === 1 ? body.body[0] : undefined
      const result = statement?.type === "ReturnStatement" ? statement.argument : body
      if (result?.type === "ObjectExpression" && isFieldProjection(result)) return
      context.report({ node: node.body, messageId: "lines", data: { lines, max } })
    }
    return {
      FunctionDeclaration: check,
      FunctionExpression: check,
      ArrowFunctionExpression: check,
    }
  },
})

/** The rule this law contributes to the plugin. */
export const rules = { "function-line-budget": functionLineBudget } satisfies Rules

/** The function budget is an error. */
export const recommended: Recommended = { "starci-fe/function-line-budget": "error" }
