/**
 * The typed require-await rule owns async functions that never await or return a promise.
 * be-async-no-await warns only about forwarding a promise, where the async contract already holds.
 */
import type { TSESTree } from "@typescript-eslint/utils"
import { walk } from "./lib/ast.ts"
import { isDeclarationFile } from "./lib/path.ts"
import { typed } from "./lib/types.ts"
import type { Recommended, RuleModule, Rules } from "./lib/rule.ts"

type FunctionNode = TSESTree.FunctionDeclaration | TSESTree.FunctionExpression | TSESTree.ArrowFunctionExpression

/** A base class, interface or framework decorator may prescribe the async signature. */
const asyncIsContractual = (fn: FunctionNode): boolean => {
    const method = fn.parent?.type === "MethodDefinition" ? fn.parent : null
    if (!method) return false
    const klass = method.parent.parent
    return method.decorators.length > 0 || method.override || Boolean(klass.superClass || klass.implements.length)
}

/** Advise on promise forwarding only when the function has no suspension point of its own. */
export const asyncNeedsAwait: RuleModule = {
    meta: {
        type: "suggestion",
        docs: { description: "Prefer forwarding an existing promise directly when the caller's error contract permits it." },
        schema: [],
        messages: {
            noAwait: "This function returns a promise without awaiting it. Prefer returning it directly without `async` when callers do not rely on synchronous throws becoming rejections.",
        },
    },
    create(context) {
        if (isDeclarationFile(context.filename)) return {}
        const { checker, toTs } = typed(context)
        const check = (fn: FunctionNode): void => {
            if (!fn.async || fn.generator || !fn.body || asyncIsContractual(fn)) return
            let suspends = false
            let forwards = false
            walk(fn.body, (node) => {
                if (node.type === "AwaitExpression" || (node.type === "ForOfStatement" && node.await)
                    || (node.type === "VariableDeclaration" && node.kind === "await using")) suspends = true
                if (suspends || forwards) return
                const result = node.type === "ReturnStatement" ? node.argument : node === fn.body && node.type !== "BlockStatement" ? node : null
                if (!result) return
                const type = checker.getTypeAtLocation(toTs(result))
                const awaited = checker.getAwaitedType(type)
                forwards = awaited !== undefined && awaited !== type && type.getProperty("then") !== undefined
            }, { intoFunctions: false })
            if (forwards && !suspends) context.report({ node: fn, messageId: "noAwait" })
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
    "starci-be/async-needs-await": "warn",
}
