/** An entity grants no relation to every reader: a relation decorator carries no `eager: true`, and the call that needs the relation asks for it. */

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
