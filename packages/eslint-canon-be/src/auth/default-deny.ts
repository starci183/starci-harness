/**
 * The rules that hold the transport half of HFS default-deny (catalog `be-default-deny` `BE_DEFAULT_DENY`).
 *
 * Every route needs a signed-in principal unless it says otherwise, and every body has a type:
 *
 *   - `no-untyped-body` refuses a `@Body()` (or `@Args()`) parameter with no type, `unknown`, `any`, `object`,
 *     `{}` or `Record<string, unknown>`; it refuses `GraphQLJSON` as a tunnel around the schema; and it refuses
 *     a `switch (input.operation)` in a transport file, because each operation is its own typed operation.
 *
 * The `APP_GUARD` registration and the app-level guard live in the composition check, not here: a rule reading
 * one file cannot see which module the app registered.
 */
import { isTransportSlot } from "../lib/transport-slots.ts"
import { decoratorName, keyName } from "../lib/ast.ts"
import { hfsOf } from "../lib/hfs.ts"
import { isDeclarationFile, normalizePath } from "../lib/path.ts"
import type { TSESTree } from "@typescript-eslint/utils"
import type { Recommended, RuleModule, Rules } from "../lib/rule.ts"

const BODY_DECORATORS = new Set(["Body", "Args"])

const isUntyped = (annotation: TSESTree.TSTypeAnnotation | undefined) => {
    if (!annotation) return true
    const type = annotation.typeAnnotation
    if (!type) return true
    if (["TSUnknownKeyword", "TSAnyKeyword", "TSObjectKeyword"].includes(type.type)) return true
    if (type.type === "TSTypeLiteral" && type.members.length === 0) return true
    if (type.type === "TSTypeReference" && type.typeName.type === "Identifier" && type.typeName.name === "Record") {
        const value = type.typeArguments?.params?.[1]
        return value?.type === "TSUnknownKeyword" || value?.type === "TSAnyKeyword"
    }
    return false
}

/** A body or argument carries a declared type, never `unknown`, `any` or GraphQLJSON. */
export const noUntypedBody: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "`@Body()` and `@Args()` parameters are typed; no GraphQLJSON tunnel; no `switch (input.operation)`." },
        schema: [],
        messages: {
            untyped: "This `@{{decorator}}()` parameter has no useful type. Declare a DTO class or contract type so the framework validates the input.",
            operationSwitch: "`switch` on an `operation` field dispatches several operations through one untyped door. Make each operation its own typed resolver or controller method.",
        },
    },
    create(context) {
        const filename = normalizePath(context.filename)
        if (isDeclarationFile(filename)) return {}
        const slot = hfsOf(context).slotOf(filename) ?? ""
        const inTransport = isTransportSlot(slot) || slot.startsWith("be.feature.transport.")
        return {
            SwitchStatement(node) {
                const discriminant = node.discriminant
                if (inTransport && discriminant.type === "MemberExpression" && keyName(discriminant.property) === "operation") {
                    context.report({ node, messageId: "operationSwitch" })
                }
            },
            Decorator(node) {
                const name = decoratorName(node)
                if (name === null || !BODY_DECORATORS.has(name)) return
                const parameter = node.parent
                if (!parameter) return
                const bound = parameter.type === "TSParameterProperty" ? parameter.parameter : parameter
                if (bound.type !== "Identifier" && bound.type !== "ObjectPattern" && bound.type !== "AssignmentPattern") return
                const annotated = bound.type === "AssignmentPattern" ? bound.left : bound
                if (isUntyped(annotated.typeAnnotation)) {
                    context.report({ node, messageId: "untyped", data: { decorator: name } })
                }
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "no-untyped-body": noUntypedBody,
} satisfies Rules

/** Every rule starts at error: public doors and typed inputs hold the default-deny boundary. */
export const recommended: Recommended = {
    "starci-be/no-untyped-body": "error",
}
