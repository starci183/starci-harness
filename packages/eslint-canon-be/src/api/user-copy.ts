/**
 * The rule that holds the messages catalog (catalog `be-user-copy-literal` `BE_USER_COPY_LITERAL`).
 *
 * Text a user reads - an exception's message, a notification's subject or body, a response's `message` or
 * `description` - lives in a per-owner `messages` catalog (Vietnamese and English), reached through the typed
 * `platform/i18n` `MessageCatalog` port by a key with named interpolation. A literal in source cannot be translated,
 * cannot be found by the key a test asserts on, and drifts the moment one call site is edited and the others are not.
 *
 *   - `user-copy-through-catalog` refuses a literal string in the three places copy is written by hand:
 *       1. the message argument of a constructed error - an instance of a class that extends the language `Error`
 *          (the constructed TYPE decides, not a `*Error` name); the built-in `Error` family itself is left for
 *          internal invariants;
 *       2. a `subject`/`title`/`body`/`text`/`message` property of an object handed to an outbound port - a call on a
 *          receiver whose type is declared by an `integrations` owner or by `platform/event-bus` or `platform/queue` (the receiver's type
 *          decides, not a method name such as `send`);
 *       3. a `message`/`description`/`title` property of an object literal built in a transport slot, except one the object literal
 *          hands to an `@nestjs/swagger` export (`@ApiOperation`, `@ApiProperty`, `@ApiResponse`, ...): that is the operation and field
 *          documentation of the REST contract, read by the developers of its clients, and `be-rest-operation-id` judges the emitted document, not this rule.
 *
 * A short, code-shaped literal (`UPPER_SNAKE`, or a single bare word with no space or punctuation - `"PLAN_NOT_FOUND"`,
 * `"pending"`) is a key or an enum value, not copy, and is left alone; so is a template literal, which this reads one
 * file's syntax for and cannot split into its static and interpolated halves without guessing. Specs get the same
 * law: fixture text is a `messages` catalog key or lives in a fixture.
 */
import { isTransportSlot } from "../lib/transport-slots.ts"
import { keyName, staticText } from "../lib/ast.ts"
import { hfsOf } from "../lib/hfs.ts"
import { isCapabilityFile } from "../lib/ports.ts"
import { typeOrigins, typed } from "../lib/types.ts"
import { isDeclarationFile } from "../lib/path.ts"
import type { TSESTree } from "@typescript-eslint/utils"
import type { Context, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"
import type { HfsView } from "../lib/hfs.ts"
import type ts from "typescript"
import { declarationsOf, sourceFileOf } from "../lib/foreign.ts"

const NOTIFY_TEXT_PROPS = new Set(["subject", "title", "body", "text", "message"])
const RESPONSE_TEXT_PROPS = new Set(["message", "description", "title"])

/** A literal that reads as prose rather than a code, an enum value or a key. */
const looksLikeCopy = (text: string) => {
    const trimmed = text.trim()
    if (!trimmed) return false
    if (/^[A-Z][A-Z0-9_]*$/.test(trimmed)) return false // a code: PLAN_NOT_FOUND
    if (/^[A-Za-z][A-Za-z0-9_-]*$/.test(trimmed)) return false // a single bare word: pending, plan-not-found
    return true
}

/** Whether a TypeScript type is a class the repository or a package declares that extends the language `Error`. */
const isCustomError = (program: ts.Program, checker: ts.TypeChecker, type: ts.Type) => {
    const declaredByLanguage = (candidate: ts.Type) => (declarationsOf(candidate.getSymbol())).some((declaration) => program.isSourceFileDefaultLibrary(sourceFileOf(declaration)))
    if (declaredByLanguage(type)) return false
    const seen = new Set<ts.Type>()
    const extendsError = (candidate: ts.Type): boolean => {
        if (seen.has(candidate)) return false
        seen.add(candidate)
        if (!candidate.isClassOrInterface()) return false
        return checker.getBaseTypes(candidate).some((base) => (declaredByLanguage(base) && base.getSymbol()?.name === "Error") || extendsError(base))
    }
    return extendsError(type)
}

/** The platform capabilities that carry a message out of the process. */
const OUTBOX_CAPABILITIES: ReadonlyArray<string> = ["event-bus", "queue"]

/** Whether a receiver's type is declared by an `integrations` owner or by `platform/event-bus` or `platform/queue`: an outbound port. */
const isOutboundPort = (context: Context, hfs: HfsView, node: Node) =>
    typeOrigins(context, node).some((origin) => (origin.module === null && hfs.tierOf(origin.file) === "integrations") || OUTBOX_CAPABILITIES.some((capability) => isCapabilityFile(hfs, origin.file, capability)))

/** The package whose decorators describe a REST contract: their text is API documentation for developers, not user copy. */
const SWAGGER = "@nestjs/swagger"

/**
 * Whether a property sits in the object-literal argument of a call of an `@nestjs/swagger` export (`@ApiOperation({ description })`,
 * `@ApiProperty({ description })`, `ApiResponse({ description })` inside `applyDecorators`), through nested object and array literals.
 */
const inSwaggerCall = (property: TSESTree.Property, swagger: ReadonlySet<string>): boolean => {
    let node: TSESTree.Node | undefined = property.parent
    while (node?.type === "ObjectExpression" || node?.type === "ArrayExpression" || node?.type === "Property") node = node.parent
    return node?.type === "CallExpression" && node.callee.type === "Identifier" && swagger.has(node.callee.name)
}

/** User-facing text is looked up in the catalog by key, never written where it is used. */
export const userCopyThroughCatalog: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A literal exception message, notification text or response copy comes from the messages catalog, not from source." },
        schema: [],
        messages: {
            exception: "`{{name}}`'s message is a literal string. A user-facing exception message comes from the per-owner messages catalog (`messages.get('<key>', params)`) through the typed `MessageCatalog` port, in Vietnamese and English, not written in source.",
            notification: "`{{property}}` of this call to an outbound port is a literal string. Notification copy comes from the messages catalog through the `MessageCatalog` port, not written at the call site.",
            response: "`{{property}}` of this response is a literal string. Response copy comes from the messages catalog through the `MessageCatalog` port, not written in source.",
        },
    },
    create(context) {
        const filename = context.filename
        if (isDeclarationFile(filename)) return {}
        const hfs = hfsOf(context)
        const slot = hfs.slotOf(filename) ?? ""
        const inTransport = isTransportSlot(slot)
        const { program, checker, toTs } = typed(context)
        const isOutboundCall = (node: Node | null | undefined) =>
            node?.type === "CallExpression" && node.callee.type === "MemberExpression" && !node.callee.computed && isOutboundPort(context, hfs, node.callee.object)
        // The local names this file binds to `@nestjs/swagger` (ApiOperation, ApiProperty, ApiResponse, ...): a call of one documents the contract.
        const swagger = new Set<string>()
        return {
            ImportDeclaration(node) {
                if (node.source.value !== SWAGGER) return
                for (const specifier of node.specifiers) if (specifier.type === "ImportSpecifier") swagger.add(specifier.local.name)
            },
            NewExpression(node) {
                const first = node.arguments[0]
                if (!first) return
                const tsNode = toTs(node)
                if (!tsNode || !isCustomError(program, checker, checker.getTypeAtLocation(tsNode))) return
                const text = staticText(first)
                if (text !== null && looksLikeCopy(text)) {
                    const name = node.callee.type === "Identifier" ? node.callee.name : "the error"
                    context.report({ node: first, messageId: "exception", data: { name } })
                }
            },
            CallExpression(node) {
                if (!isOutboundCall(node)) return
                const objectArg = node.arguments.find((argument): argument is TSESTree.ObjectExpression => argument.type === "ObjectExpression")
                if (!objectArg) return
                for (const property of objectArg.properties) {
                    if (property.type !== "Property") continue
                    const key = keyName(property.key)
                    if (!key || !NOTIFY_TEXT_PROPS.has(key)) continue
                    const text = staticText(property.value)
                    if (text !== null && looksLikeCopy(text)) context.report({ node: property.value, messageId: "notification", data: { property: key } })
                }
            },
            Property(node) {
                if (!inTransport) return
                const key = keyName(node.key)
                if (!key || !RESPONSE_TEXT_PROPS.has(key)) return
                const text = staticText(node.value)
                if (text === null || !looksLikeCopy(text)) return
                if (isOutboundCall(node.parent?.parent)) return // already judged as notification copy
                if (inSwaggerCall(node, swagger)) return // contract text for developers, judged with the document (`be-rest-operation-id`)
                context.report({ node: node.value, messageId: "response", data: { property: key } })
            },
        }
    },
}

/** The rule this law contributes to the plugin. */
export const rules = {
    "user-copy-through-catalog": userCopyThroughCatalog,
} satisfies Rules

/** Starts at error: a hand-written user-facing string is never a warning. */
export const recommended: Recommended = {
    "starci-be/user-copy-through-catalog": "error",
}
