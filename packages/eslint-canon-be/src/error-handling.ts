/**
 * The rules that hold HFS errors and their handling (catalog R38 `BE_ERROR_HOME`, R40 `BE_LOGGER_REQUIRED`, R108
 * `BE_ERROR_CAUSE_DROPPED`).
 *
 * One habit: a failure is either named where its owner lives, or it is visible. Every question is answered by TYPE and by
 * the owner that declares the type (BE-CONVENTION 1.8, 3.1): no rule here matches a class, receiver or file by its name.
 *
 *   - `catch-must-account` refuses a `catch` (and a promise `.catch`) that swallows. A handler passes when it rethrows,
 *     returns an outcome carrying the caught error, or calls a method on a receiver typed `Logger` from `platform/logging`.
 *     A failure is logged once, where it is answered (contexts/code/be/error/log.yaml): outside the owners that answer failures (`platform/errors`,
 *     `platform/logging`, and the handler bases of `platform/cqrs` and `platform/jobs`) a handler that logs through the `Logger`
 *     and also lets a throw escape is refused as a double log, since the base or the global filter logs it again.
 *   - `replacement-throw-carries-cause` (R108 `BE_ERROR_CAUSE_DROPPED`) refuses a `throw` that escapes a `catch` (or a
 *     promise `.catch` handler) and neither rethrows the caught value nor carries it: the replacement capability error
 *     takes the exact caught value as `cause` (contexts/code/be/error/catch.yaml). A value the rule cannot see through (a parameter, a call that
 *     is handed the caught value) counts as carrying, so a kept cause is never reported.
 *   - `error-home` keeps every error class where its owner is: a class that derives from `DomainError` is declared only in
 *     `errors/<capability>.error.ts` of its own owner (a root workspace package places its errors freely), and a class that derives from the built-in `Error` some other way
 *     (`AbstractException`, a framework `HttpException` subclass, a bare `extends Error`) is refused.
 *   - `throw-domain-error` refuses a `throw` whose type does not derive from `DomainError` (`throw new Error`, the Nest
 *     `HttpException` family, a thrown string or object), and a domain owner that throws a platform error outward. A rejection is
 *     a throw: `Promise.reject(value)` and the `reject(value)` of a `new Promise((resolve, reject) => ...)` executor are judged
 *     the same way, so the one form that also satisfies Sonar S7746 (`throw` in an async function) and S6671 (an Error rejects)
 *     is `throw new <C>Error(...)`. A value caught by a `catch` clause or by the rejection handler of `.catch(onRejected)` or `.then(onFulfilled, onRejected)` is rethrown as it is.
 *
 * The error base of every file is `DomainError` as `@starci/common` declares it: both rules ask the type checker where the class is declared,
 * so a family of an app (which imports it through the re-export of `platform/errors`), of a root workspace package and of a `@starci` package
 * passes the same test. A root workspace package has no owner layout to place its subclasses in.
 *   - `error-family-shape` holds the one shape of `errors/<c>.error.ts`: a `<C>ErrorCode` string enum, a
 *     `<C>_ERROR_KINDS: Record<<C>ErrorCode, ErrorKind>` table, and an empty `<C>Error extends DomainError<<C>ErrorCode>`.
 *     Code uniqueness across the repository is the architecture machine's job, not a single file's.
 */
import { nameOrValue, some, walk } from "./lib/ast.ts"
import {
    derives,
    derivesFromBuiltinError,
    derivesFromErrorBase,
    errorHomeOf,
    isCommonType,
    isOwnedBy,
    isOwnedType,
    ownerName,
    partsOf,
    typeOf,
} from "./lib/declared.ts"
import { hfsOf } from "./lib/hfs.ts"
import { normalizePath } from "./lib/path.ts"
import { typed } from "./lib/types.ts"
import { isNode } from "./lib/rule.ts"
import type ts from "typescript"
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import type { Context, Node, Recommended, RuleModule, Rules } from "./lib/rule.ts"
import type { HfsView } from "./lib/hfs.ts"

/** A function that can be a promise `.catch` handler. */
type Handler = TSESTree.ArrowFunctionExpression | TSESTree.FunctionExpression

/** True when `name` is used as a value in `node` (not just as the object of `name.message`). */
const carriesCaught = (node: Node | null | undefined, name: string | null): boolean => {
    if (!name) return false
    let carried = false
    walk(node, (child) => {
        if (child.type !== "Identifier" || child.name !== name) return
        let inner: Node = child
        while (inner.parent && (inner.parent.type === "TSAsExpression" || inner.parent.type === "TSNonNullExpression" || inner.parent.type === "TSTypeAssertion")) inner = inner.parent
        const parent = inner.parent
        if (parent?.type === "MemberExpression" && parent.object === inner) return
        carried = true
    })
    return carried
}

const paramName = (fn: Handler): string | null => {
    const first = fn.params?.[0]
    return first?.type === "Identifier" ? first.name : null
}

/** The platform capabilities that answer a failure, and so may log one they also rethrow: the global filter, the adapter and the handler bases. */
const FAILURE_ANSWERERS = Object.freeze(["errors", "logging", "cqrs", "jobs"])

/** Every failure is rethrown, logged through the logger port, or returned as an outcome carrying its cause. */
export const catchMustAccount: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A catch rethrows, calls a method on a `Logger` receiver, or returns an outcome that carries the cause." },
        schema: [],
        messages: {
            empty: "This `catch` is empty, so the failure vanishes. Rethrow it, log it through the `Logger` of `platform/logging`, or return a typed outcome carrying it as `cause`.",
            swallowed:
                "This `catch` neither rethrows, logs through the `Logger` of `platform/logging`, nor returns an outcome carrying the caught error, so the failure leaves no trace. Rethrow it, log it through the `Logger`, or return a typed outcome with `cause`.",
            loggedAndThrown:
                "This `catch` logs the failure through the `Logger` and then throws, so it is logged twice: the handler base or the global errors filter logs what escapes (contexts/code/be/error/log.yaml). Throw without logging here (carry the caught value as `cause`), or handle it here without throwing.",
        },
    },
    create(context) {
        const filename = context.filename
        // the owners that answer a failure: the global filter, the adapter, and the handler bases that log once and rethrow
        const answers = FAILURE_ANSWERERS.some((capability) => isOwnedBy(hfsOf(context), filename, "platform", capability))
        /** A call of a method on a receiver whose type is the `Logger` port declared by `platform/logging`. */
        const isLoggerCall = (node: Node): boolean =>
            node.type === "CallExpression" &&
            node.callee.type === "MemberExpression" &&
            isOwnedType(context, node.callee.object, "Logger", "platform", "logging")
        const accounts = (body: Node, param: string | null): boolean =>
            some(
                body,
                (node) =>
                    node.type === "ThrowStatement" ||
                    isLoggerCall(node) ||
                    (node.type === "ReturnStatement" && node.argument !== null && carriesCaught(node.argument, param)),
                { intoFunctions: false },
            )
        const logs = (body: Node): boolean => some(body, isLoggerCall, { intoFunctions: false })
        const checkBlock = (reportNode: Node, body: TSESTree.BlockStatement, param: string | null): void => {
            if (body.body.length === 0) context.report({ node: reportNode, messageId: "empty" })
            else if (!accounts(body, param)) context.report({ node: reportNode, messageId: "swallowed" })
            else if (!answers && escapingThrows(body).length > 0 && logs(body)) context.report({ node: reportNode, messageId: "loggedAndThrown" })
        }
        return {
            CatchClause(node) {
                checkBlock(node, node.body, node.param?.type === "Identifier" ? node.param.name : null)
            },
            CallExpression(node) {
                if (node.callee.type !== "MemberExpression" || node.callee.computed) return
                if (node.callee.property.type !== "Identifier" || node.callee.property.name !== "catch") return
                const handler = node.arguments[0]
                if (!handler || (handler.type !== "ArrowFunctionExpression" && handler.type !== "FunctionExpression")) return
                if (handler.body.type === "BlockStatement") {
                    checkBlock(handler, handler.body, paramName(handler))
                } else if (!isLoggerCall(handler.body) && !carriesCaught(handler.body, paramName(handler))) {
                    context.report({ node: handler, messageId: "swallowed" })
                }
            },
        }
    },
}

/** The statements of a catch body that escape it: nested functions, nested handlers and guarded `try` blocks are not. */
const escapingThrows = (body: TSESTree.BlockStatement): TSESTree.ThrowStatement[] => {
    const found: TSESTree.ThrowStatement[] = []
    const visit = (node: unknown): void => {
        if (!isNode(node)) return
        if (node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression") return
        if (node.type === "CatchClause") return
        if (node.type === "ThrowStatement") found.push(node)
        if (node.type === "TryStatement") {
            // a throw of the guarded block lands in the nested handler, which is judged on its own
            if (!node.handler) visit(node.block)
            visit(node.finalizer)
            return
        }
        const entries: [string, unknown][] = Object.entries(node)
        for (const [key, value] of entries) {
            if (key === "parent" || key === "loc" || key === "range") continue
            if (Array.isArray(value)) {
                const items: readonly unknown[] = value
                items.forEach(visit)
            } else visit(value)
        }
    }
    body.body.forEach(visit)
    return found
}

/** The variable `identifier` names at its position, or null. */
const variableOf = (sourceCode: Readonly<TSESLint.SourceCode>, identifier: TSESTree.Identifier): TSESLint.Scope.Variable | null => {
    for (let scope: TSESLint.Scope.Scope | null = sourceCode.getScope(identifier); scope; scope = scope.upper) {
        const variable = scope.set.get(identifier.name)
        if (variable) return variable
    }
    return null
}

/**
 * True when the thrown value carries the caught one: it is the caught binding, it uses it as a value, or it is a variable
 * whose initializer or an assignment uses it. Anything the rule cannot see through is taken as carrying, so it never
 * reports a throw that might keep the cause.
 */
const throwCarriesCaught = (sourceCode: Readonly<TSESLint.SourceCode>, argument: Node, caught: string): boolean => {
    if (carriesCaught(argument, caught)) return true
    let value: Node = argument
    while (value.type === "TSAsExpression" || value.type === "TSNonNullExpression" || value.type === "TSTypeAssertion") value = value.expression
    if (value.type === "Identifier") {
        const variable = variableOf(sourceCode, value)
        // an unresolved global or an import cannot carry this catch's value, but a parameter may hold anything
        if (!variable) return false
        if (variable.defs.some((def) => def.type === "Parameter")) return true
        if (variable.defs.some((def) => def.node.type === "VariableDeclarator" && def.node.init && carriesCaught(def.node.init, caught))) return true
        return variable.references.some((reference) => reference.isWrite() && reference.writeExpr && carriesCaught(reference.writeExpr, caught))
    }
    return false
}

/** A catch that replaces the caught failure passes the caught value on as the replacement's `cause` (contexts/code/be/error/catch.yaml). */
export const replacementThrowCarriesCause: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A throw that escapes a catch rethrows the caught value or carries it (as `cause`) in the replacement." },
        schema: [],
        messages: {
            dropped:
                "This `throw` replaces the caught failure without carrying it, so the stack and the original error are lost. Pass the exact caught value as `cause` of the capability error (`new <C>Error({ code, cause: {{name}} })`) or rethrow it.",
            unbound:
                "This `throw` replaces a failure its `catch` never bound, so the original error is lost. Bind it (`catch (error)`) and pass it as `cause` of the capability error, or rethrow it.",
        },
    },
    create(context) {
        const sourceCode = context.sourceCode
        const check = (body: TSESTree.BlockStatement, param: Node | null | undefined): void => {
            const caught = param?.type === "Identifier" ? param.name : null
            for (const statement of escapingThrows(body)) {
                const argument = statement.argument
                if (caught === null) {
                    context.report({ node: statement, messageId: "unbound" })
                    continue
                }
                if (throwCarriesCaught(sourceCode, argument, caught)) continue
                context.report({ node: statement, messageId: "dropped", data: { name: caught } })
            }
        }
        return {
            CatchClause(node) {
                // a destructured binding names parts of the failure, not the failure itself; the rule cannot tell which part is kept
                if (node.param && node.param.type !== "Identifier") return
                check(node.body, node.param)
            },
            CallExpression(node) {
                if (node.callee.type !== "MemberExpression" || node.callee.computed) return
                if (node.callee.property.type !== "Identifier" || node.callee.property.name !== "catch") return
                const handler = node.arguments[0]
                if (!handler || (handler.type !== "ArrowFunctionExpression" && handler.type !== "FunctionExpression")) return
                if (handler.body.type !== "BlockStatement") return
                if (handler.params[0] && handler.params[0].type !== "Identifier") return
                check(handler.body, handler.params[0])
            },
        }
    },
}

/**
 * The test world (slot `be.tests.world`) is the TEST COMPOSITION ROOT and owns no capability folder: its one error class
 * `TestWorldError` lives in `test-world.error.ts` at the world root, which is the world's `errors/<capability>.error.ts`.
 * Only that file is a home; a nested `fakes/**` file, a spec and every other owner stay judged by `errors/<c>.error.ts`.
 */
const isWorldErrorHome = (hfs: HfsView, filename: string): boolean => {
    const placed = hfs.classify(filename)
    return placed.slot === "be.tests.world" && placed.path === `${placed.root}/test-world.error.ts`
}

/** True when a class of a unit spec (`<name>.spec.ts`) is local to it: neither exported by declaration nor by an `export { Name }` list. */
const isSpecLocalClass = (filename: string, node: TSESTree.ClassDeclaration | TSESTree.ClassExpression): boolean => {
    const id = node.id
    if (!/\.spec\.[cm]?ts$/.test(filename) || !id) return false
    if (node.parent?.type === "ExportNamedDeclaration" || node.parent?.type === "ExportDefaultDeclaration") return false
    const program = node.parent?.type === "Program" ? node.parent : null
    if (!program) return node.type === "ClassDeclaration" || node.type === "ClassExpression"
    return !program.body.some((statement) => statement.type === "ExportNamedDeclaration" && !statement.source && statement.specifiers.some((specifier) => nameOrValue(specifier.local) === id.name))
}

/** An error class is declared at its owner in `errors/<capability>.error.ts` and derives from `DomainError`. */
export const errorHome: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "An error class derives from `DomainError` and is declared only in `errors/<capability>.error.ts` of its owner." },
        schema: [],
        messages: {
            place: "`{{name}}` derives from `DomainError` but is not declared in `errors/{{owner}}.error.ts` of its owner. An owner has one error class, in that file; move it there.",
            mustExtendDomainError:
                "`{{name}}` derives from the built-in `Error` without deriving from `DomainError` (`AbstractException`, a framework exception or a bare `extends Error`). Extend `DomainError` from `platform/errors` in the owner's `errors/<capability>.error.ts`; in a root workspace package, extend `DomainError` from `@starci/common`.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const filename = normalizePath(context.filename)
        const check = (node: TSESTree.ClassDeclaration | TSESTree.ClassExpression): void => {
            if (!node.id) return
            const type = typeOf(context, node.id)
            if (!type) return
            if (derivesFromErrorBase(context, type)) {
                if (hfs.tierOf(filename) === "package" || isWorldErrorHome(hfs, filename)) return
                // A spec-local subclass of the abstract base is a test double for code that takes any DomainError, not an error family.
                if (isSpecLocalClass(filename, node)) return
                const home = errorHomeOf(hfs, filename)
                const owner = ownerName(hfs.ownerOf(filename))
                if (!home || home.capability !== owner) context.report({ node: node.id, messageId: "place", data: { name: node.id.name, owner: owner ?? "<capability>" } })
            } else if (derivesFromBuiltinError(context, type)) {
                context.report({ node: node.id, messageId: "mustExtendDomainError", data: { name: node.id.name } })
            }
        }
        return { ClassDeclaration: check, ClassExpression: check }
    },
}

/** The variable a thrown identifier names is the parameter of a `catch` clause or of a promise `.catch` handler. */
const isCaughtValue = (context: Context, identifier: TSESTree.Identifier): boolean => {
    for (let scope: TSESLint.Scope.Scope | null = context.sourceCode.getScope(identifier); scope; scope = scope.upper) {
        const variable = scope.set.get(identifier.name)
        if (!variable) continue
        return variable.defs.some((definition) => {
            if (definition.type === "CatchClause") return true
            if (definition.type !== "Parameter") return false
            const fn = definition.node
            const call = fn.parent
            // The rejection handler of a promise: the one argument of `.catch(onRejected)`, or the second of `.then(onFulfilled, onRejected)`.
            const handler = (method: string): boolean => call?.type === "CallExpression" && call.callee.type === "MemberExpression" && !call.callee.computed
                && call.callee.property.type === "Identifier" && call.callee.property.name === method
                && call.arguments[method === "catch" ? 0 : 1] === fn
            return (
                (fn.type === "ArrowFunctionExpression" || fn.type === "FunctionExpression") &&
                (handler("catch") || handler("then")) &&
                fn.params[0] === definition.name
            )
        })
    }
    return false
}

/** The call is `Promise.reject(...)`. */
const isPromiseReject = (call: TSESTree.CallExpression): boolean => {
    const callee = call.callee
    return callee.type === "MemberExpression" && !callee.computed && callee.object.type === "Identifier" && callee.object.name === "Promise" && callee.property.type === "Identifier" && callee.property.name === "reject"
}

/** The call is the `reject` parameter (the second one) of the executor of `new Promise(...)`. */
const isExecutorReject = (context: Context, call: TSESTree.CallExpression): boolean => {
    if (call.callee.type !== "Identifier") return false
    const name = call.callee.name
    for (let scope: TSESLint.Scope.Scope | null = context.sourceCode.getScope(call); scope; scope = scope.upper) {
        const variable = scope.set.get(name)
        if (!variable) continue
        return variable.defs.some((definition) => {
            if (definition.type !== "Parameter") return false
            const fn = definition.node
            const owner = fn.parent
            return (
                (fn.type === "ArrowFunctionExpression" || fn.type === "FunctionExpression") &&
                owner?.type === "NewExpression" &&
                owner.callee.type === "Identifier" &&
                owner.callee.name === "Promise" &&
                owner.arguments[0] === fn &&
                fn.params[1] === definition.name
            )
        })
    }
    return false
}

/** A framework signal a throw may carry beside a domain error: the class `name`, exported by the package `module`. */
interface ControlFlowSignal {
    readonly name: string
    readonly module: string
}

/**
 * The closed list of framework control-flow signals: BullMQ reads them with `instanceof` to fail a job without a retry, to delay it or to wait
 * for its children, so they cannot derive from `DomainError`. BullMQ is owned by `platform/queue` (the infra-owner rule), which is where they are thrown.
 * The rule option `controlFlowSignals` replaces this list; an app has no other way to extend it.
 */
export const CONTROL_FLOW_SIGNALS: readonly ControlFlowSignal[] = Object.freeze([
    { name: "UnrecoverableError", module: "bullmq" },
    { name: "DelayedError", module: "bullmq" },
    { name: "WaitingChildrenError", module: "bullmq" },
])

/** The `controlFlowSignals` option of the rule, when the config gives one. */
const readSignals = (option: unknown): readonly ControlFlowSignal[] | undefined => {
    if (typeof option !== "object" || option === null || !("controlFlowSignals" in option) || !Array.isArray(option.controlFlowSignals)) return undefined
    return option.controlFlowSignals.filter((entry): entry is ControlFlowSignal => typeof entry?.name === "string" && typeof entry?.module === "string")
}

/** Every thrown value is a `DomainError` of the owner that throws it, or one of the framework control-flow signals. */
export const throwDomainError: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A thrown value's type derives from `DomainError` (or is a listed framework control-flow signal); a domain owner never throws a platform error outward." },
        schema: [{
            type: "object",
            properties: { controlFlowSignals: { type: "array", items: { type: "object", properties: { name: { type: "string" }, module: { type: "string" } }, required: ["name", "module"], additionalProperties: false } } },
            additionalProperties: false,
        }],
        messages: {
            bareError: "`throw new Error(...)` carries a sentence and no code, so nothing downstream can group or map it. Throw the `<C>Error` of the owning capability with one of its codes.",
            framework: "`throw new {{name}}(...)` carries an HTTP status and no identity. Throw the `<C>Error` of the owning capability; the one filter of `platform/errors` maps its code to a status.",
            notDomainError: "This `throw` does not throw a `DomainError`. Throw the `<C>Error` of the owning capability with one of its codes, or return an `Outcome` and let the transport unwrap it; a root workspace package throws an error that derives from `DomainError` of `@starci/common`.",
            platformThrown: "A domain owner throws `{{name}}`, an error of a platform owner. Translate it into the error of this capability so platform details do not cross the boundary.",
            rejectNotDomainError: "This rejection does not carry a `DomainError`. In an `async` function or a promise callback write `throw new <C>Error(...)` with one of the capability's codes (`return Promise.reject(value)` is Sonar S7746, and a value that is no `DomainError` breaks this rule); in a `new Promise` executor reject with the `<C>Error` of the owning capability.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const filename = normalizePath(context.filename)
        const { checker } = typed(context)
        const isHttpException = (type: ts.Type): boolean => derives(checker, type, (name, file: string) => name === "HttpException" && /\/node_modules\/@nestjs\/common\//.test(file))
        const signals = readSignals(context.options[0]) ?? CONTROL_FLOW_SIGNALS
        const isSignal = (type: ts.Type): boolean => derives(checker, type, (name, file: string) => signals.some((signal) => signal.name === name && file.includes(`/node_modules/${signal.module}/`)))
        /** Judges the value a statement throws or a call rejects with; a rejection that is no domain error has its own message. */
        const judge = (thrown: TSESTree.Node, rejection: boolean): void => {
            if (thrown.type === "Identifier" && isCaughtValue(context, thrown)) return
            const type = typeOf(context, thrown)
            const parts = partsOf(type)
            const foreign = parts.find((part) => !derivesFromErrorBase(context, part) && (rejection || !isSignal(part)))
            if (parts.length === 0 || foreign) {
                if (rejection) context.report({ node: thrown, messageId: "rejectNotDomainError" })
                else if (foreign && isHttpException(foreign)) {
                    context.report({ node: thrown, messageId: "framework", data: { name: foreign.getSymbol()?.name ?? "HttpException" } })
                } else if (foreign && derivesFromBuiltinError(context, foreign)) {
                    context.report({ node: thrown, messageId: "bareError" })
                } else {
                    context.report({ node: thrown, messageId: "notDomainError" })
                }
                return
            }
            if (hfs.tierOf(filename) !== "domain") return
            for (const part of parts) {
                const declarations = part.getSymbol()?.declarations ?? []
                const platform = declarations.find((declaration) => hfs.tierOf(String(declaration.getSourceFile().fileName).replace(/\\/g, "/")) === "platform")
                if (platform) {
                    context.report({ node: thrown, messageId: "platformThrown", data: { name: part.getSymbol()?.name } })
                    return
                }
            }
        }
        return {
            ThrowStatement(node) {
                if (node.argument) judge(node.argument, false)
            },
            CallExpression(node) {
                if (!isPromiseReject(node) && !isExecutorReject(context, node)) return
                const reason = node.arguments[0]
                if (reason === undefined || reason.type === "SpreadElement") context.report({ node, messageId: "rejectNotDomainError" })
                else judge(reason, true)
            },
        }
    },
}

const words = (kebab: string): string[] => kebab.split("-")
/** The first letter of a word in upper case; an empty word fails as reading a missing letter does. */
const initial = (word: string): string => {
    const first = word[0]
    if (first === undefined) throw new TypeError("Cannot read properties of undefined (reading 'toUpperCase')")
    return first.toUpperCase()
}
const pascal = (kebab: string): string => words(kebab).map((word) => initial(word) + word.slice(1)).join("")
const upperSnake = (kebab: string): string => words(kebab).join("_").toUpperCase()

/** The exported declaration inside an `export ...` statement, else null. */
const exportedDeclaration = (statement: TSESTree.ProgramStatement): TSESTree.NamedExportDeclarations | null => (statement.type === "ExportNamedDeclaration" ? statement.declaration : null)

/** The name a declarator binds when it binds an identifier, else undefined. */
const declaratorName = (declarator: TSESTree.VariableDeclarator): string | undefined => (declarator.id.type === "Identifier" ? declarator.id.name : undefined)

/** The name of a declaration's `id` when that id is an identifier, else undefined. */
const declaredName = (declaration: TSESTree.NamedExportDeclarations): string | undefined => {
    const id = "id" in declaration ? declaration.id : null
    return id?.type === "Identifier" ? id.name : undefined
}

/** The params of the type-argument list a node holds under `key` (`typeArguments`, or the older parser's `typeParameters`), else undefined. */
const typeParamsUnder = (node: Node | null | undefined, key: string): TSESTree.TypeNode[] | undefined => {
    if (!node) return undefined
    const value: unknown = Reflect.get(node, key)
    return isNode(value) && value.type === "TSTypeParameterInstantiation" ? value.params : undefined
}

/** The one shape of an owner's `errors/<capability>.error.ts`. */
export const errorFamilyShape: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "`errors/<c>.error.ts` exports one code enum, one `Record<Code, ErrorKind>` table and one empty error class." },
        schema: [],
        messages: {
            noCode: "This file must export `enum {{pascal}}ErrorCode` with one member per code of the capability.",
            extra: "`{{name}}` is an extra export. An error family file exports only `{{pascal}}ErrorCode`, `{{upper}}_ERROR_KINDS` and `{{pascal}}Error`.",
            memberValue: "`{{member}}` must be a string literal `{{upper}}_<WHAT>` in upper snake case with no `_EXCEPTION` or `_ERROR` suffix.",
            noKinds: "This file must export `const {{upper}}_ERROR_KINDS: Record<{{pascal}}ErrorCode, ErrorKind>` so the compiler proves every code has a kind.",
            kindsType: "`{{upper}}_ERROR_KINDS` must be annotated `Record<{{pascal}}ErrorCode, ErrorKind>` with `ErrorKind` from `platform/errors` (which re-exports `@starci/common`); only that annotation makes the table exhaustive.",
            noClass: "This file must export `class {{pascal}}Error extends DomainError<{{pascal}}ErrorCode> {}`, the one error class of the capability.",
            classShape: "`{{pascal}}Error` must extend `DomainError<{{pascal}}ErrorCode>` from `platform/errors` (which re-exports `@starci/common`) and declare nothing beyond its JSDoc: no body, no per-case subclass.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const home = errorHomeOf(hfs, normalizePath(context.filename))
        // the home's capability is the required group of its pattern, so it is always present
        if (!home || home.capability === undefined) return {}
        const data = { pascal: pascal(home.capability), upper: upperSnake(home.capability) }
        const codeName = `${data.pascal}ErrorCode`
        const kindsName = `${data.upper}_ERROR_KINDS`
        const className = `${data.pascal}Error`
        return {
            Program(program) {
                const declared = program.body.map(exportedDeclaration).filter((declaration): declaration is TSESTree.NamedExportDeclarations => Boolean(declaration))
                const enums = declared.filter((declaration): declaration is TSESTree.TSEnumDeclaration => declaration.type === "TSEnumDeclaration")
                const code = enums.find((declaration) => declaration.id.name === codeName)
                if (!code) context.report({ node: program, loc: { line: 1, column: 0 }, messageId: "noCode", data })
                else {
                    const prefix = new RegExp(`^${data.upper}_[A-Z0-9]+(?:_[A-Z0-9]+)*$`)
                    for (const member of code.body?.members ?? code.members) {
                        const value = member.initializer
                        const text = value?.type === "Literal" && typeof value.value === "string" ? value.value : null
                        if (text === null || !prefix.test(text) || /_(?:EXCEPTION|ERROR)$/.test(text)) {
                            context.report({ node: member, messageId: "memberValue", data: { ...data, member: nameOrValue(member.id) } })
                        }
                    }
                }
                const kinds = declared.find((declaration): declaration is TSESTree.VariableDeclaration => declaration.type === "VariableDeclaration" && declaration.declarations.some((d) => declaratorName(d) === kindsName))
                // the declarator is found whenever `kinds` is, since `kinds` is the declaration holding it
                const declarator = kinds?.declarations.find((d) => declaratorName(d) === kindsName)
                if (!declarator) context.report({ node: program, loc: { line: 1, column: 0 }, messageId: "noKinds", data })
                else {
                    const annotation = declarator.id.typeAnnotation?.typeAnnotation
                    const args = typeParamsUnder(annotation, "typeArguments") ?? typeParamsUnder(annotation, "typeParameters") ?? []
                    const isRecord = annotation?.type === "TSTypeReference" && annotation.typeName.type === "Identifier" && annotation.typeName.name === "Record"
                    const [keyArg, valueArg] = args
                    const keyOk = keyArg?.type === "TSTypeReference" && keyArg.typeName.type === "Identifier" && keyArg.typeName.name === codeName
                    const valueOk = args.length === 2 && valueArg?.type === "TSTypeReference" && isCommonType(context, valueArg, "ErrorKind")
                    if (!isRecord || args.length !== 2 || !keyOk || !valueOk) context.report({ node: declarator.id, messageId: "kindsType", data })
                }
                const cls = declared.find((declaration): declaration is TSESTree.ClassDeclarationWithName => declaration.type === "ClassDeclaration" && declaration.id?.name === className)
                if (!cls) context.report({ node: program, loc: { line: 1, column: 0 }, messageId: "noClass", data })
                else {
                    const parent = cls.superClass
                    const args = typeParamsUnder(cls, "superTypeArguments") ?? typeParamsUnder(cls, "superTypeParameters") ?? []
                    const parentOk = parent && isCommonType(context, parent, "DomainError")
                    const [codeArg] = args
                    const argOk = args.length === 1 && codeArg?.type === "TSTypeReference" && codeArg.typeName.type === "Identifier" && codeArg.typeName.name === codeName
                    if (!parentOk || !argOk || cls.body.body.length > 0) context.report({ node: cls.id, messageId: "classShape", data })
                }
                for (const statement of program.body) {
                    const declaration = exportedDeclaration(statement)
                    const isExport = statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration" || statement.type === "ExportAllDeclaration"
                    if (!isExport) continue
                    const name =
                        declaration?.type === "VariableDeclaration"
                            ? declaration.declarations.map(declaratorName).find((n) => n !== kindsName)
                            : declaration ? declaredName(declaration) : undefined
                    if (declaration === null || declaration === undefined) {
                        context.report({ node: statement, messageId: "extra", data: { ...data, name: statement.type } })
                    } else if (name !== undefined && name !== codeName && name !== kindsName && name !== className) {
                        context.report({ node: declaration, messageId: "extra", data: { ...data, name } })
                    } else if (name === undefined && declaration.type !== "VariableDeclaration") {
                        context.report({ node: declaration, messageId: "extra", data: { ...data, name: declaration.type } })
                    }
                }
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "catch-must-account": catchMustAccount,
    "replacement-throw-carries-cause": replacementThrowCarriesCause,
    "error-home": errorHome,
    "throw-domain-error": throwDomainError,
    "error-family-shape": errorFamilyShape,
} satisfies Rules

/** All start at error: HFS has no baseline, and the migration lanes clear the debt before a repository adopts them. */
export const recommended: Recommended = {
    "starci-be/catch-must-account": "error",
    "starci-be/replacement-throw-carries-cause": "error",
    "starci-be/error-home": "error",
    "starci-be/throw-domain-error": "error",
    "starci-be/error-family-shape": "error",
}
