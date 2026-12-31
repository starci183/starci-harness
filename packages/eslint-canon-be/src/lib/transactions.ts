/**
 * Questions a rule asks about the database handle and its transactions, told from what the file writes (lib/names.ts): a value is an
 * `EntityManager` because its annotation says so, because `InjectEntityManagerOf` decorates it, or because a transaction handed it over; its name
 * says nothing.
 *
 * NOT KNOWN HERE: a manager whose type no line of this file writes, such as one inherited from an imported class or returned by an imported function.
 */
import { decoratorsOf, isExportOf, memberName, typesOf, unwrapped, variableOf } from "./names.ts"
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import type { Context, Node } from "./rule.ts"

/** The handles of `typeorm` a value can be. */
export type Connection = "EntityManager" | "DataSource" | "QueryRunner"

const CONNECTIONS: readonly Connection[] = ["EntityManager", "DataSource", "QueryRunner"]

/** The one injector of an EntityManager: `InjectEntityManagerOf("<database>")`. */
const INJECTOR = "InjectEntityManagerOf"

/**
 * Which database handle a value is.
 *
 * @param context - The ESLint rule context.
 * @param node - An expression.
 * @returns The handle; null when the value is none, or this file does not say.
 */
export const connectionOf = (context: Context, node: Node): Connection | null => {
    const value = unwrapped(node)
    const types = typesOf(context, node)
    const named = CONNECTIONS.find((name) => types.some((type) => isExportOf(type, "typeorm", name)))
    if (named !== undefined) return named
    if (value.type === "MemberExpression" && memberName(value) === "manager" && connectionOf(context, value.object) !== null) return "EntityManager"
    if (decoratorsOf(context, value).some(({ origin }) => origin?.name === INJECTOR)) return "EntityManager"
    if (value.type !== "Identifier") return null
    const definition = variableOf(context, value)?.defs[0]
    if (definition?.type === "Variable" && definition.node.id === definition.name && definition.node.init !== null) return connectionOf(context, definition.node.init)
    if (definition?.type !== "Parameter" || definition.node.params[0] !== definition.name) return null
    const call = definition.node.parent
    return call?.type === "CallExpression" && transactionCallback(context, call) === definition.node ? "EntityManager" : null
}

/**
 * The callback of a `.transaction(...)` call on a manager or data source, or null.
 *
 * @param context - The ESLint rule context.
 * @param node - A CallExpression.
 * @returns The arrow or function expression that receives the transactional manager.
 */
export const transactionCallback = (context: Context, node: TSESTree.CallExpression): TSESTree.ArrowFunctionExpression | TSESTree.FunctionExpression | null => {
    const callee = unwrapped(node.callee)
    if (callee.type !== "MemberExpression" || memberName(callee) !== "transaction") return null
    const callback = node.arguments.at(-1)
    if (callback?.type !== "ArrowFunctionExpression" && callback?.type !== "FunctionExpression") return null
    return connectionOf(context, callee.object) === null ? null : callback
}

/**
 * The variable an identifier resolves to, looking outward from the identifier's own scope.
 *
 * @param {object} sourceCode - The ESLint source code.
 * @param {object} node - An Identifier.
 * @returns {object | null} The scope variable.
 */
export const resolveVariable = (sourceCode: Readonly<TSESLint.SourceCode>, node: TSESTree.Identifier): TSESLint.Scope.Variable | null => {
    for (let scope: TSESLint.Scope.Scope | null = sourceCode.getScope(node); scope; scope = scope.upper) {
        const variable = scope.set.get(node.name)
        if (variable) return variable
    }
    return null
}
