
import ts from "typescript"
import { hfsOf } from "../lib/hfs.ts"
import { isDeclarationFile, isSpecFile, normalizePath } from "../lib/path.ts"
import { typed } from "../lib/types.ts"
import type { Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"
import { declarationsOf } from "../lib/foreign.ts"

/** Decorators that make a class a provider the container builds. */
const PROVIDER_DECORATORS = new Set(["Injectable", "Controller", "Resolver", "CommandHandler", "QueryHandler"])

/** True when the declaration carries a provider decorator. */
const isProviderDeclaration = (declaration: ts.Declaration): boolean => {
    if (!ts.isClassDeclaration(declaration) && !ts.isClassExpression(declaration)) return false
    return (ts.getDecorators(declaration) ?? []).some((decorator) => {
        const expression = ts.isCallExpression(decorator.expression) ? decorator.expression.expression : decorator.expression
        return ts.isIdentifier(expression) && PROVIDER_DECORATORS.has(expression.text)
    })
}

/** Providers are built by the container, not by `new` (a spec constructs its subject with typed doubles). */
export const noNewInjectable: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "No `new X()` of a class declared as a provider outside a spec." },
        schema: [],
        messages: {
            construct: "`new {{name}}()` builds a provider by hand, bypassing the container's scope and overrides. Inject it, or register it as a provider.",
        },
    },
    create(context) {
        const filename = normalizePath(context.filename)
        if (isDeclarationFile(filename) || isSpecFile(filename) || (hfsOf(context).slotOf(filename) ?? "").startsWith("be.tests.")) return {}
        const { checker, toTs } = typed(context)
        return {
            NewExpression(node) {
                if (node.callee.type !== "Identifier") return
                const tsNode = toTs(node.callee)
                let symbol = tsNode ? checker.getSymbolAtLocation(tsNode) : undefined
                if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
                if (declarationsOf(symbol).some(isProviderDeclaration)) context.report({ node, messageId: "construct", data: { name: node.callee.name } })
            },
        }
    },
}

/** No mutable state at module scope. */
export const noModuleLet: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "No `let` or `var` at module scope." },
        schema: [],
        messages: {
            mutable: "`{{kind}}` at module scope is process-wide mutable state shared by every request and test. Keep the state in an injected provider.",
        },
    },
    create(context) {
        if (isDeclarationFile(context.filename)) return {}
        const check = (node: Node): void => {
            if (node.type === "VariableDeclaration" && node.kind !== "const") context.report({ node, messageId: "mutable", data: { kind: node.kind } })
        }
        return {
            Program(node) {
                for (const statement of node.body) {
                    check(statement)
                    if (statement.type === "ExportNamedDeclaration" && statement.declaration) check(statement.declaration)
                }
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "no-new-injectable": noNewInjectable,
    "no-module-let": noModuleLet,
} satisfies Rules

/** All start at error: HFS has one module shape and no baseline. */
export const recommended: Recommended = {
    "starci-be/no-new-injectable": "error",
    "starci-be/no-module-let": "error",
}
