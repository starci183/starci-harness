/**
 * `query-needs-limit`: a list read on the `EntityManager` states its bound: `take` stands in its options. The other right way, small tables read whole,
 * is not ours, since no table says that it stays small.
 *
 * The manager is known by the type this file writes for it (lib/transactions.ts).
 *
 * WHAT IT LETS THROUGH: options that come whole from another place (`find(Order, options)`, `{ ...page }` of a parameter), since this file does not say
 * what they hold; and a manager this file writes no type for.
 */
import { keyText, memberName, unwrapped, variableOf } from "../lib/names.ts"
import { connectionOf } from "../lib/transactions.ts"
import type { TSESTree } from "@typescript-eslint/utils"
import type { Context, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"

const LIST_READS = new Set(["find", "findBy", "findAndCount", "findAndCountBy"])

/** The object an expression stands for: written in place, or a `const` of this file. */
const writtenObject = (context: Context, node: Node): TSESTree.ObjectExpression | null => {
    const value = unwrapped(node)
    if (value.type === "ObjectExpression") return value
    if (value.type !== "Identifier") return null
    const definition = variableOf(context, value)?.defs[0]
    return definition?.type === "Variable" && definition.node.init !== null && definition.node.id.type === "Identifier" ? writtenObject(context, definition.node.init) : null
}

/** Whether the options state a bound, or hold something this file does not show. */
const mayBeBounded = (context: Context, node: Node): boolean => {
    const options = writtenObject(context, node)
    if (options === null) return true
    return options.properties.some((property) => property.type === "SpreadElement" ? mayBeBounded(context, property.argument) : keyText(property.key) === "take")
}

/** A list read states its bound. */
export const queryNeedsLimit: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A list read on the EntityManager carries `take`." },
        schema: [],
        messages: {
            limit: "`{{method}}` reads every row there will ever be. Read a page: `find(Entity, { where, order, take })`, with a cursor for the next one.",
        },
    },
    create(context) {
        return {
            CallExpression(node) {
                const callee = unwrapped(node.callee)
                if (callee.type !== "MemberExpression") return
                const method = memberName(callee)
                if (method === null || !LIST_READS.has(method) || connectionOf(context, callee.object) !== "EntityManager") return
                // `findBy` takes a filter alone, so it can state no bound
                const options = method.endsWith("By") ? undefined : node.arguments[1]
                if (options === undefined || !mayBeBounded(context, options)) context.report({ node, messageId: "limit", data: { method } })
            },
        }
    },
}

/** The rules of this file, by name. */
export const rules = { "query-needs-limit": queryNeedsLimit } satisfies Rules
/** On at error. */
export const recommended: Recommended = { "starci-be/query-needs-limit": "error" }
