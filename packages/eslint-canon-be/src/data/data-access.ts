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

import ts from "typescript"
import type { TSESTree } from "@typescript-eslint/utils"
import { nameOrValue, walk } from "../lib/ast.ts"
import { hfsOf, inTestWorld } from "../lib/hfs.ts"
import { isGlobalName, originOf, typesOf } from "../lib/names.ts"
import { tierOfModule } from "../lib/slots.ts"
import { connectionOf, resolveVariable, transactionCallback } from "../lib/transactions.ts"
import { inDatabaseCapability, inCli, infraTypeOf } from "../lib/persistence.ts"
import { originsOfType, typed } from "../lib/types.ts"
import type { Context, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"

/** The shared manager is injected by name, as a constructor parameter, and called directly. */
export const namedEntityManagerOnly: RuleModule = {
    meta: {
        type: "problem",
        docs: {
            description:
                "A `DataSource` or `QueryRunner` is not awaited out of a value outside the platform database capability, the cli app and the test world, and there is no `getRepository`.",
        },
        schema: [],
        messages: {
            exposed:
                "`{{type}}` is written here outside the platform database capability, the cli app and the test world. A wrapper service that returns, holds or hands out a connection is the same door as injecting it: the connection is opened and held only by `platform/database`, and everything else calls the shared EntityManager through its named injector.",
            getRepository:
                "`.getRepository(...)` binds a handle to ONE entity and hides which connection it came from. Call the shared manager directly: `manager.find(Entity, ...)`, `manager.save(Entity, ...)`, `tx.insert(Entity, ...)`.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const filename = context.filename
        const mayHoldConnections = inDatabaseCapability(hfs, filename) || inCli(hfs, filename) || inTestWorld(hfs, filename)
        const CONNECTION_TYPES = new Set(["DataSource", "QueryRunner"])
        /** The connection type of a checker type (awaited), else null. */
        const connectionOfType = (type: ts.Type | null | undefined): string | null => {
            if (!type) return null
            const { checker } = typed(context)
            const awaited = checker.getAwaitedType(type) ?? type
            const origin = originsOfType(checker, awaited).find((entry) => entry.module === "typeorm" && CONNECTION_TYPES.has(entry.name))
            return origin ? origin.name : null
        }
        return {
            AwaitExpression(node) {
                if (mayHoldConnections) return
                const { checker, toTs } = typed(context)
                const tsNode = toTs(node)
                const type = tsNode ? connectionOfType(checker.getTypeAtLocation(tsNode)) : null
                if (type) context.report({ node, messageId: "exposed", data: { type } })
            },
            CallExpression(node) {
                const callee = node.callee
                if (callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier") return
                if (callee.property.name !== "getRepository") return
                if (infraTypeOf(context, callee.object)) context.report({ node, messageId: "getRepository" })
            },
        }
    },
}

// -- transactions ----------------------------------------------------------------------------------

/** The leftmost expression of a member chain: `this.deps.em` gives the `this`. */
const rootOf = (expression: Node): Node => {
    let current = expression
    while (current.type === "MemberExpression" || current.type === "TSNonNullExpression") current = current.type === "MemberExpression" ? current.object : current.expression
    return current
}

/** Whether an identifier position reads a value (a property name, a key or a type name does not). */
const readsValue = (node: TSESTree.Identifier): boolean => {
    const parent = node.parent
    if (parent.type === "MemberExpression" && parent.property === node && !parent.computed) return false
    if (parent.type === "Property" && parent.key === node && !parent.computed && !parent.shorthand) return false
    return !parent.type.startsWith("TS") || ["TSNonNullExpression", "TSAsExpression", "TSSatisfiesExpression"].includes(parent.type)
}

/**
 * Everything inside a transaction receives the transactional manager, not one declared outside it.
 *
 * LET THROUGH, for the file does not say it: a manager whose type nobody writes here (inherited from an imported class, returned by an imported
 * function), one taken out of `this` inside the callback by destructuring, and a method called from the callback that uses its own manager.
 */
export const noOuterManagerInTransaction: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "Inside `<manager>.transaction(async (tx) => ...)`, every call uses `tx`, never another `EntityManager` declared outside the callback." },
        schema: [],
        messages: {
            outerManager:
                "`{{name}}` is an EntityManager from OUTSIDE this transaction callback. A call through it runs and commits on its own, which is how half a write survives a rollback. Use the manager the callback received.",
        },
    },
    create(context) {
        const sourceCode = context.sourceCode
        /** Whether the value written at `node` was declared outside the callback spanning `range`. */
        const declaredOutside = (node: Node, range: TSESTree.Range): boolean => {
            const root = rootOf(node)
            if (root.type === "ThisExpression") return true
            if (root.type !== "Identifier") return false
            const variable = resolveVariable(sourceCode, root)
            const declaration = variable?.defs[0]?.name
            return declaration ? (declaration.range[0] < range[0] || declaration.range[1] > range[1]) : false
        }
        return {
            CallExpression(node) {
                const callback = transactionCallback(context, node)
                if (!callback) return
                walk(callback.body, (child) => {
                    const isReference = child.type === "MemberExpression" || (child.type === "Identifier" && readsValue(child))
                    if (!isReference || connectionOf(context, child) !== "EntityManager") return
                    if (declaredOutside(child, callback.range)) context.report({ node: child, messageId: "outerManager", data: { name: sourceCode.getText(child) } })
                })
            },
        }
    },
}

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

// -- `be-transaction-external-call` ---------------------------------------------------------------------------------------------

/** The platform types whose calls leave the process. */
const PLATFORM_EXTERNAL_TYPES = new Set(["HttpClient", "MessagePublisher"])

/** Every receiver of a call chain, outermost first: `this.stripe.charges.create()` gives `this.stripe.charges`, `this.stripe`, `this`. */
const receiversOf = (callee: Node): Node[] => {
    const receivers: Node[] = []
    let current: Node | null = callee.type === "MemberExpression" ? callee.object : null
    while (current) {
        receivers.push(current)
        if (current.type === "MemberExpression") current = current.object
        else if (current.type === "CallExpression") current = current.callee.type === "MemberExpression" ? current.callee.object : null
        else if (current.type === "TSNonNullExpression") current = current.expression
        else current = null
    }
    return receivers
}

/** A returned closure is a value. Keep inspecting an IIFE, a callback passed to a call or a local function used in the transaction. */
const deferredCall = (context: Context, call: TSESTree.CallExpression, callback: Node): boolean => {
    for (let fn: Node | undefined = call.parent; fn && fn !== callback; fn = fn.parent) {
        if (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression" && fn.type !== "FunctionDeclaration") continue
        const parent: Node = fn.parent
        if (parent.type === "ReturnStatement" || (parent.type === "ArrowFunctionExpression" && parent.body === fn)) return true
        const id = fn.type === "FunctionDeclaration" ? fn.id : parent.type === "VariableDeclarator" ? parent.id : null
        if (id?.type !== "Identifier") continue
        const binding = resolveVariable(context.sourceCode, id)
        if (binding && binding.references.every(ref => !ref.isRead() || ref.identifier.parent.type === "ReturnStatement")) return true
    }
    return false
}

/**
 * No transaction spans an external call: commit first, then call out (or write an outbox message inside the transaction).
 *
 * A receiver is external when the type written for it, or the value itself, is imported from `integrations/**`, or is the `HttpClient` or
 * `MessagePublisher` of the platform.
 *
 * LET THROUGH, for the file does not say it: a client whose type nobody writes here (the result of a factory, a member of an imported type), and a
 * method called from the callback that calls out by itself.
 */
export const noExternalCallInTransaction: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "An HTTP, SDK or publish call does not run inside `<manager>.transaction(async (tx) => ...)`." },
        schema: [],
        messages: {
            external:
                "`{{call}}` runs inside `.transaction(...)`. A database transaction held open for as long as an external call takes means: the call fails after the transaction already did its work and now has to be undone by hand, or the call succeeds and the transaction then rolls back, and the two systems disagree with no way back. Commit the transaction, then make the call - or write an outbox message inside the transaction and let a worker deliver it after commit.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const sourceCode = context.sourceCode
        /** Whether a value is imported from `integrations/**`, or written with a type from there or the platform's `HttpClient` / `MessagePublisher`. */
        const isExternalReceiver = (node: Node): boolean =>
            [originOf(context, node), ...typesOf(context, node)].some((origin) => {
                if (origin?.kind !== "import" || origin.from === null) return false
                const tier = tierOfModule(hfs, context.filename, origin.from)
                return tier === "integrations" || (tier === "platform" && PLATFORM_EXTERNAL_TYPES.has(origin.name))
            })
        return {
            CallExpression(node) {
                const callback = transactionCallback(context, node)
                if (!callback) return
                walk(callback.body, (child) => {
                    if (child.type !== "CallExpression") return
                    const { callee } = child
                    if (isGlobalName(context, callee, "fetch") || receiversOf(callee).some(isExternalReceiver)) {
                        if (deferredCall(context, child, callback)) return
                        context.report({ node: child, messageId: "external", data: { call: sourceCode.getText(callee).slice(0, 60) } })
                    }
                })
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "no-outer-manager-in-transaction": noOuterManagerInTransaction,
    "no-eager-relation": noEagerRelation,
    "no-external-call-in-transaction": noExternalCallInTransaction,
    "named-entity-manager-only": namedEntityManagerOnly,
} satisfies Rules

/** Every rule of this law ships at `error`; a repository is fixed before it adopts the plugin, never given a weaker level. */
export const recommended: Recommended = {
    "starci-be/no-outer-manager-in-transaction": "error",
    "starci-be/no-eager-relation": "error",
    "starci-be/no-external-call-in-transaction": "error",
    "starci-be/named-entity-manager-only": "error",
}
