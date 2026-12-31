/**
 * The rules that hold `contexts/code/data.md` (`be-transaction-external-call`, `be-unnamed-data-access`).
 *
 * The database is reached one way: the shared TypeORM `EntityManager`, injected through `InjectEntityManagerOf("<database>")`
 * with the name of a declared database as a string literal, called directly. A receiver is known by the type this file writes for it
 * (lib/names.ts, lib/transactions.ts) and every path question goes through the HFS slot view: no variable name, no path regular
 * expression, no spec exemption.
 *
 * - `named-entity-manager-only` - no `getRepository(...)` on a manager or data source, and outside the platform database
 *   capability, the cli app and the test world no `DataSource` or `QueryRunner` is awaited out of a value.
 * - `no-outer-manager-in-transaction` - inside `<manager>.transaction(async (tx) => ...)` every call uses `tx`; any other
 *   `EntityManager` that was declared outside the callback is refused.
 * - `no-eager-relation` - a relation decorator carries no `eager: true`.
 * - `no-external-call-in-transaction` (`be-transaction-external-call`) - inside a transaction callback, no call through a receiver typed from
 *   `integrations/**`, `HttpClient` or `MessagePublisher`, and no `fetch`.
 */

import type { TSESTree } from "@typescript-eslint/utils"
import { nameOrValue } from "../lib/ast.ts"
import type { Recommended, RuleModule, Rules } from "../lib/rule.ts"

// -- contexts/code/data.md ------------------------------------------------------

/** Relation decorators whose `eager` option can grant the relation to every caller. */
const RELATION_DECORATORS = /^(?:ManyToOne|OneToOne|OneToMany|ManyToMany)$/

/** A relation is asked for by the call site that needs it; the entity grants no relation eagerly. */
export const noEagerRelation: RuleModule = {
    meta: {
        type: "problem",
        docs: {
            description: "A relation decorator carries no `eager: true` (contexts/code/data.md).",
        },
        schema: [],
        messages: {
            eager:
                "`@{{decorator}}(..., { eager: true })` grants this relation to every caller whether it asked for it or not, so a query that wants one column now pays for the whole tree. State the relation in the `relations` the call site writes, and drop `eager` here.",
        },
    },
    create(context) {
        return {
            Decorator(node) {
                const expression = node.expression
                if (expression.type !== "CallExpression") return
                if (expression.callee.type !== "Identifier" || !RELATION_DECORATORS.test(expression.callee.name)) return
                for (const argument of expression.arguments) {
                    if (argument.type !== "ObjectExpression") continue
                    const eagerProperty = argument.properties.find(
                        (property): property is TSESTree.ObjectExpressionProperty =>
                            property.type === "Property"
                            && !property.computed
                            && nameOrValue(property.key) === "eager",
                    )
                    if (!eagerProperty) continue
                    if (eagerProperty.value.type === "Literal" && eagerProperty.value.value === true) {
                        context.report({ node, messageId: "eager", data: { decorator: expression.callee.name } })
                    }
                }
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "no-eager-relation": noEagerRelation,
} satisfies Rules

/** Every rule of this law ships at `error`; a repository is fixed before it adopts the plugin, never given a weaker level. */
export const recommended: Recommended = {
    "starci-be/no-eager-relation": "error",
}
