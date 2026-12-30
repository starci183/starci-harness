/**
 * The rules that hold what a provider's constructor may receive and what production source may contain
 * (catalog `be-unnamed-data-access` `BE_UNNAMED_DATA_ACCESS`, `be-raw-inject` `BE_RAW_INJECT`, `be-source-form` `BE_SOURCE_FORM`).
 *
 * A service is unit-tested with `Test.createTestingModule` and a token double for every constructor dependency. That
 * only works when every dependency is a NAMED token and no dependency is a hidden door to the database or a fake:
 *
 *   - `provider-param-token` (`be-raw-inject`): a constructor parameter of a Nest provider (a class carrying a `@nestjs/*` class
 *     decorator) is typed by a CLASS (the token Nest resolves), or carries an `Inject<Thing>()` decorator bound to a
 *     named token. A primitive, a union, a `Map`, a function type, an interface or a type alias has no runtime
 *     token: it is either a broken provider or a raw string/number injection.
 *
 * Every question about a type asks where the type is DECLARED (`typeOrigins`), every question about a path asks the HFS
 * slot view.
 */
import ts from "typescript"
import type { TSESTree } from "@typescript-eslint/utils"
import { paramParts } from "../lib/ast.ts"
import { typed, typeOrigins } from "../lib/types.ts"
import type { Context, Recommended, RuleModule, Rules } from "../lib/rule.ts"
import { declarationsOf } from "../lib/foreign.ts"

/** A class of either form. */
type ClassNode = TSESTree.ClassDeclaration | TSESTree.ClassExpression

// -- provider-param-token --------------------------------------------------------------------------

/** The convention's injector vocabulary: `Inject` or `Inject<Thing>`. */
const INJECT_NAME = /^Inject(?:[A-Z][A-Za-z0-9]*)?$/

/** True when a decorator expression is a call of an `Inject*` function, or of anything typed `TypedParameterDecorator<T>`. */
const isInjector = (context: Context, decorator: TSESTree.Decorator): boolean => {
    const expression = decorator.expression
    const callee = expression.type === "CallExpression" ? expression.callee : expression
    const name = callee.type === "Identifier" ? callee.name : callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier" ? callee.property.name : ""
    if (INJECT_NAME.test(name)) return true
    if (expression.type !== "CallExpression") return false
    const { checker, toTs } = typed(context)
    const tsCall = toTs(expression)
    return Boolean(tsCall && checker.getTypeAtLocation(tsCall).aliasSymbol?.name === "TypedParameterDecorator")
}

/** True when a class is a Nest provider-like: it carries a class decorator declared by a `@nestjs/*` package. */
const isNestClass = (context: Context, node: ClassNode): boolean =>
    (node.decorators ?? []).some((decorator) => {
        const callee = decorator.expression.type === "CallExpression" ? decorator.expression.callee : decorator.expression
        return typeOrigins(context, callee).some((origin) => origin.module !== null && origin.module.startsWith("@nestjs/"))
    })

/** True when a written type is a plain reference to one class: the token Nest resolves from the emitted metadata. */
const isClassToken = (context: Context, annotation: TSESTree.TypeNode): boolean => {
    if (annotation.type !== "TSTypeReference") return false
    const { checker, toTs } = typed(context)
    const tsNode = toTs(annotation)
    if (!tsNode) return false
    const type = checker.getTypeFromTypeNode(tsNode)
    const symbol = type.getSymbol()
    if (!symbol || (symbol.flags & ts.SymbolFlags.Class) === 0) return false
    const declaration = declarationsOf(symbol).find((entry) => ts.isClassDeclaration(entry) || ts.isClassExpression(entry))
    return Boolean(declaration)
}

/** A provider's constructor parameter is a class token or carries a named-token injector. */
export const providerParamToken: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A constructor parameter of a Nest provider is typed by a class or carries an `Inject<Thing>()` decorator bound to a named token." },
        schema: [],
        messages: {
            untokened:
                "`{{name}}` is injected with no token Nest can resolve: its type `{{type}}` is not a class and the parameter carries no `Inject<Thing>()`. A primitive, a `Map`, a union, a function type or an interface has no runtime identity. Declare a `unique symbol` token and an `Inject<Thing>()` in the owner's `<owner>.decorators.ts` and decorate the parameter, or inject the class that owns the value.",
            unannotated:
                "`{{name}}` is injected without a type annotation, so nothing names its token. Annotate it with a class, or decorate it with the owner's `Inject<Thing>()`.",
        },
    },
    create(context) {
        const sourceCode = context.sourceCode
        const check = (classNode: ClassNode): void => {
            if (!isNestClass(context, classNode)) return
            for (const member of classNode.body.body) {
                if (member.type !== "MethodDefinition" || member.kind !== "constructor" || !member.value?.params) continue
                for (const param of member.value.params) {
                    const { target, decorators } = paramParts(param)
                    if (decorators.some((decorator) => isInjector(context, decorator))) continue
                    const name = target.type === "Identifier" ? target.name : sourceCode.getText(target)
                    const annotation = target.typeAnnotation?.typeAnnotation
                    if (!annotation) context.report({ node: target, messageId: "unannotated", data: { name } })
                    else if (!isClassToken(context, annotation)) context.report({ node: target, messageId: "untokened", data: { name, type: sourceCode.getText(annotation) } })
                }
            }
        }
        return { ClassDeclaration: check, ClassExpression: check }
    },
}

// -- no-test-double-in-source ----------------------------------------------------------------------

/** The words that mark a test double. */
const DOUBLE_WORDS = new Set(["mock", "fake", "stub"])

/**
 * The words of an identifier: `MockExpertAgentService` gives `Mock Expert Agent Service`, `fakeClock` gives `fake Clock`,
 * `FAKE_CLOCK` gives `FAKE CLOCK`, `HTTPStub` gives `HTTP Stub`. A word is whole: `Faker` and `Mockingbird` are not `Fake`
 * and `Mock`.
 */
const wordsOf = (name: string): string[] =>
    name
        .split(/[^A-Za-z0-9]+/)
        .flatMap((part) => part.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|[0-9]+/g) ?? [])

/** The double marker word an identifier carries, else null. */
export const doubleWordOf = (name: string): string | null => wordsOf(name).find((word) => DOUBLE_WORDS.has(word.toLowerCase())) ?? null

/** The rules this law contributes to the plugin. */
export const rules = {
    "provider-param-token": providerParamToken,
} satisfies Rules

/** Every rule of this law ships at `error`. */
export const recommended: Recommended = {
    "starci-be/provider-param-token": "error",
}
