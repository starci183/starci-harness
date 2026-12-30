/** The typed require-await rule skips empty bodies. Check that gap once and accept forwarded promises. */
import type { TSESTree } from "@typescript-eslint/utils"
import { isDeclarationFile } from "../lib/path.ts"
import type { Recommended, RuleModule, Rules } from "../lib/rule.ts"

type FunctionNode = TSESTree.FunctionDeclaration | TSESTree.FunctionExpression | TSESTree.ArrowFunctionExpression

/** A base class, interface or framework decorator may prescribe the async signature. */
const asyncIsContractual = (fn: FunctionNode): boolean => {
    const method = fn.parent?.type === "MethodDefinition" ? fn.parent : null
    if (!method) return false
    const klass = method.parent.parent
    return method.decorators.length > 0 || method.override || Boolean(klass.superClass || klass.implements.length)
}

/** An empty async body outside a prescribed contract does no asynchronous work. */
export const asyncNeedsAwait: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "An empty function has no asynchronous work." },
        schema: [],
        messages: {
            noAwait: "This async function has an empty body. Remove async or return the promise required by the contract.",
        },
    },
    create(context) {
        if (isDeclarationFile(context.filename)) return {}
        const check = (fn: FunctionNode): void => {
            if (!fn.async || fn.generator || fn.body?.type !== "BlockStatement" || fn.body.body.length > 0) return
            if (!asyncIsContractual(fn)) context.report({ node: fn, messageId: "noAwait" })
        }
        return { FunctionDeclaration: check, FunctionExpression: check, ArrowFunctionExpression: check }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "async-needs-await": asyncNeedsAwait,
} satisfies Rules

/** The typed require-await error remains in the borrowed rules. */
export const recommended: Recommended = {
    "starci-be/async-needs-await": "error",
}
