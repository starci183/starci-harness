/**
 * `query-needs-limit`: a list read on the `EntityManager` states its bound: `take` stands in its options. The other right way, small tables read whole,
 * is not ours, since no table says that it stays small.
 *
 * A read by the primary key `id`, of one value or of `In(ids)`, is bounded by what it was asked and owes nothing.
 *
 * The manager is known by the type this file writes for it (lib/transactions.ts).
 *
 * WHAT IT LETS THROUGH: options that come whole from another place (`find(Order, options)`, `{ ...page }` of a parameter), since this file does not say
 * what they hold; a manager this file writes no type for; and a query builder.
 */
import { keyText, memberName, originOf, unwrapped, variableOf } from "../lib/names.ts"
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

/** Whether a filter on `id` names its rows: a value or `In(...)`, and not another operator of typeorm (`Not`, `MoreThan`). */
const namesRows = (context: Context, node: Node): boolean => {
    const value = unwrapped(node)
    if (value.type !== "CallExpression") return true
    const operator = originOf(context, value.callee)
    return operator?.from !== "typeorm" || operator.name === "In"
}

/** Whether a filter picks its rows by the primary key; several filters (`[a, b]`) each do. */
const isByKey = (context: Context, node: Node): boolean => {
    const value = unwrapped(node)
    if (value.type === "ArrayExpression") return value.elements.every((element) => element !== null && isByKey(context, element))
    return writtenObject(context, value)?.properties.some((property) => property.type === "Property" && keyText(property.key) === "id" && namesRows(context, property.value)) ?? false
}

/** Whether the options state a bound, or hold something this file does not show. */
const mayBeBounded = (context: Context, node: Node): boolean => {
    const options = writtenObject(context, node)
    if (options === null) return true
    return options.properties.some((property) => {
        if (property.type === "SpreadElement") return mayBeBounded(context, property.argument)
        const key = keyText(property.key)
        return key === "take" || (key === "where" && isByKey(context, property.value))
    })
}

/** Whether a list read is bounded. `findBy` takes a filter alone, so only the key bounds it. */
const isBounded = (context: Context, method: string, options: Node | undefined): boolean => {
    if (options === undefined) return false
    return method.endsWith("By") ? isByKey(context, options) : mayBeBounded(context, options)
}

/** A list read states its bound. */
export const queryNeedsLimit: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A list read on the EntityManager carries `take`, or names its rows by `id`." },
        schema: [],
        messages: {
            limit: "`{{method}}` reads every row there will ever be. Read a page: `find(Entity, { where, order, take })`, with a cursor for the next one. Where all of them are needed, go page by page; a `take` that cuts rows off in silence is a worse fault.",
        },
    },
    create(context) {
        return {
            CallExpression(node) {
                const callee = unwrapped(node.callee)
                if (callee.type !== "MemberExpression") return
                const method = memberName(callee)
                if (method === null || !LIST_READS.has(method) || connectionOf(context, callee.object) !== "EntityManager") return
                if (!isBounded(context, method, node.arguments[1])) context.report({ node, messageId: "limit", data: { method } })
            },
        }
    },
}

/** The rules of this file, by name. */
export const rules = { "query-needs-limit": queryNeedsLimit } satisfies Rules
/** On at error. */
export const recommended: Recommended = { "starci-be/query-needs-limit": "error" }
