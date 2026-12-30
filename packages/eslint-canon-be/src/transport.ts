/**
 * The rules that hold BE-CONVENTION 1.6 (`be-transport-shape` `BE_TRANSPORT_SHAPE`).
 *
 * A transport handler (a resolver method, a controller action, a gateway message handler, a consumer, a job, a CLI
 * entry) maps its input, dispatches exactly one command or query on the injected bus and maps the result. It injects
 * nothing else, wraps nothing in an envelope and accepts no free-form JSON.
 *
 * Scope comes from the HFS slot view (`be.transport.*`, `be.transport.http`); what a receiver is comes from its TYPE
 * (`CommandBus`, `QueryBus`, `RequestLocale` are judged by where they are declared); what a decorator is comes
 * from the import that binds it. No rule tests a directory spelled in a path pattern or a variable name.
 */
import ts from "typescript"
import { walk } from "./lib/ast.ts"
import { hfsOf } from "./lib/hfs.ts"
import { decoratorArguments, decoratorCallee, importOf, isImportedFrom } from "./lib/import-source.ts"
import { isTransportSlot, KIND_DOOR_SLOTS } from "./lib/transport-slots.ts"
import { isPackageType, typeOrigins, typed } from "./lib/types.ts"
import type { TSESTree } from "@typescript-eslint/utils"
import type { Context, Node, Recommended, RuleModule, Rules } from "./lib/rule.ts"
import type { HfsView } from "./lib/hfs.ts"
import { declarationsOf, sourceFileOf } from "./lib/foreign.ts"

/** The HTTP route decorators of `@nestjs/common` (`Sse` is a route too: a `text/event-stream` GET that needs its own evidence). */
const HTTP_ROUTES = ["Get", "Post", "Put", "Patch", "Delete", "All", "Options", "Head", "Sse"]

/** The GraphQL operation decorators of `@nestjs/graphql`. */
const GRAPHQL_OPERATIONS = ["Query", "Mutation", "Subscription", "ResolveField"]

/** The slot of REST doors. */
const HTTP_SLOT = "be.transport.http"

/** Slots whose classes are entered through a method the framework calls on a queue. */
const PLAIN_ENTRY_SLOTS = new Set<string | null>(["be.transport.message"])

/** True for the decorators that make a method a transport handler (a socket handler belongs to the realtime kind, which has its own laws). */
const isRouteDecorator = (context: Context, decorator: TSESTree.Decorator): boolean => {
    const callee = decoratorCallee(decorator)
    return isImportedFrom(context, callee, "@nestjs/common", HTTP_ROUTES)
        || isImportedFrom(context, callee, "@nestjs/graphql", GRAPHQL_OPERATIONS)
}

/** True when the class declares (transitively through its members' decorators) nothing but is a transport door: it has handler methods. */
const handlerMethods = (context: Context, node: TSESTree.ClassDeclaration, slot: string | null): TSESTree.MethodDefinition[] => node.body.body.filter((member): member is TSESTree.MethodDefinition => {
    if (member.type !== "MethodDefinition" || member.kind !== "method" || member.static) return false
    if ((member.decorators ?? []).some((decorator) => isRouteDecorator(context, decorator))) return true
    return PLAIN_ENTRY_SLOTS.has(slot) && member.accessibility !== "private" && member.accessibility !== "protected"
})

/** The bus receivers of `@nestjs/cqrs`. */
const isBus = (context: Context, node: Node): boolean => isPackageType(context, node, "CommandBus", "@nestjs/cqrs") || isPackageType(context, node, "QueryBus", "@nestjs/cqrs")

/** True when a declaration file is owned by the capability `capability` of a platform slot. */
const declaredByCapability = (hfs: HfsView, file: string, capability: string): boolean => hfs.slotOf(file) === "be.platform" && hfs.ownerOf(file)?.split("/").pop() === capability

/** The decorators a node carries, read off a node whose type is not known (undefined when it has none). */
const decoratorsOf = (node: Node | undefined): TSESTree.Decorator[] | undefined => (node && "decorators" in node ? node.decorators : undefined)

// -- transport-is-thin -------------------------------------------------------------------------------------

/** What a transport class may hold, by the type of the injected value. */
const isAllowedInjection = (context: Context, hfs: HfsView, slot: string | null, annotation: TSESTree.TypeNode): boolean => {
    const origins = typeOrigins(context, annotation)
    return origins.some((origin) => {
        if ((origin.name === "CommandBus" || origin.name === "QueryBus") && origin.module === "@nestjs/cqrs") return true
        if (origin.name === "RequestLocale" && slot === HTTP_SLOT && declaredByCapability(hfs, origin.file, "i18n")) return true
        return false
    })
}

/** True for a decorator that injects: `Inject` of Nest, or a function declared in a `*.decorators.ts` file, or a `@nestjs/typeorm` injector. */
const isInjectorDecorator = (context: Context, decorator: TSESTree.Decorator): boolean => {
    const callee = decoratorCallee(decorator)
    if (callee?.type !== "Identifier") return false
    const found = importOf(context, callee)
    if (found?.source === "@nestjs/common" && found.imported === "Inject") return true
    if (found?.source === "@nestjs/typeorm") return true
    const { checker, toTs } = typed(context)
    let symbol = checker.getSymbolAtLocation(toTs(callee))
    if (symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0) symbol = checker.getAliasedSymbol(symbol)
    return (declarationsOf(symbol)).some((declaration) => sourceFileOf(declaration).fileName.replace(/\\/g, "/").endsWith(".decorators.ts"))
}

/** Counts the bus dispatches (`<bus>.execute(...)`) a method makes, closures included. */
const dispatchesOf = (context: Context, method: TSESTree.MethodDefinition): number => {
    let count = 0
    walk(method.value.body, (node) => {
        if (node.type === "CallExpression" && node.callee.type === "MemberExpression" && !node.callee.computed && node.callee.property.type === "Identifier" && node.callee.property.name === "execute" && isBus(context, node.callee.object)) count += 1
    })
    return count
}

/** Statements and expressions that are a decision or a repetition: none of them belongs in a door. */
const DECISION_NODES = new Set(["IfStatement", "SwitchStatement", "ConditionalExpression", "LogicalExpression", "ForStatement", "ForInStatement", "ForOfStatement", "WhileStatement", "DoWhileStatement", "TryStatement", "ThrowStatement"])

/** What an injected type is to a door: `bus`, `locale`, or null. */
const injectedKind = (context: Context, annotation: TSESTree.TypeNode): "bus" | "locale" | null => {
    const origins = typeOrigins(context, annotation)
    if (origins.some((origin) => (origin.name === "CommandBus" || origin.name === "QueryBus") && origin.module === "@nestjs/cqrs")) return "bus"
    if (origins.some((origin) => origin.name === "RequestLocale" && origin.module === null)) return "locale"
    return null
}

/** True for `this.<name>` where name is one of `names`. */
const isThisMember = (expression: Node | null | undefined, names: ReadonlySet<string>): boolean => expression?.type === "MemberExpression" && !expression.computed && expression.object.type === "ThisExpression" && expression.property.type === "Identifier" && names.has(expression.property.name)

/** A door maps its input, dispatches exactly one message on the injected bus and returns the (mapped) result. */
export const transportIsThin: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A transport class injects only `CommandBus`/`QueryBus`, and every handler method maps its input, dispatches exactly one command or query and returns the result: no decision, no loop, no other call." },
        schema: [],
        messages: {
            none: "`{{name}}` never dispatches. A transport handler calls `execute(new <Message>(...))` on the injected bus exactly once; anything it does instead belongs in a handler.",
            many: "`{{name}}` dispatches {{count}} times. A transport handler dispatches exactly one command or query; a second dispatch is orchestration that belongs in the handler of one message.",
            branch: "`{{what}}` is a decision or a loop in a door. A transport method only maps its input, dispatches one message and returns the result; a branch here is business logic that no unit spec covers. Move it into the service the handler calls. The inbox claim of a delivery is made by the service the handler calls.",
            call: "`{{what}}` is a call a door does not make. A door calls the injected bus (`execute`), `unwrapOutcome` of `platform/primitives`, and pure mapper functions imported from a `*.mapper.ts`; everything else is logic that belongs in a service.",
            noReturn: "`{{name}}` dispatches but never returns the result. A resolver or controller action returns what the bus answered (mapped by a pure mapper function if it must change shape).",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const slot = hfs.slotOf(context.filename)
        // a webhook or realtime door answers to its own kind laws (webhooks.mjs, realtime.mjs), not to the one-dispatch shape
        if (!isTransportSlot(slot) || slot === null || KIND_DOOR_SLOTS.includes(slot)) return {}
        const sourceCode = context.sourceCode
        const isMapper = (callee: TSESTree.Expression): boolean => {
            if (callee.type !== "Identifier") return false
            const found = importOf(context, callee)
            return found !== null && /(?:^|\/)[^/]+\.mapper(?:\.[cm]?[jt]s)?$/.test(found.source.replace(/\\/g, "/"))
        }
        /** `unwrapOutcome` of `platform/primitives`, resolved by the symbol the name binds to, not by its spelling. */
        const isUnwrapOutcome = (callee: TSESTree.Expression): boolean => {
            if (callee.type !== "Identifier") return false
            const { checker, toTs } = typed(context)
            const tsNode = toTs(callee)
            let symbol = tsNode && checker.getSymbolAtLocation(tsNode)
            if (symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0) symbol = checker.getAliasedSymbol(symbol)
            return symbol?.getName() === "unwrapOutcome" && (declarationsOf(symbol)).some((declaration) => declaredByCapability(hfs, sourceFileOf(declaration).fileName, "primitives"))
        }
        return {
            ClassDeclaration(node) {
                // A Nest module class (`@Module`) wires the door into the container (registers consumers and jobs); it is not a door.
                if ((node.decorators ?? decoratorsOf(node.parent) ?? []).some((decorator) => isImportedFrom(context, decoratorCallee(decorator), "@nestjs/common", "Module"))) return
                const locales = new Set<string>()
                const classify = (name: string | null, annotation: TSESTree.TypeNode): void => {
                    if (name === null) return
                    if (injectedKind(context, annotation) === "locale") locales.add(name)
                }
                const constructor = node.body.body.find((member): member is TSESTree.MethodDefinition => member.type === "MethodDefinition" && member.kind === "constructor")
                for (const original of constructor?.value.params ?? []) {
                    const param = original.type === "TSParameterProperty" ? original.parameter : original
                    const annotation = param.typeAnnotation?.typeAnnotation
                    if (annotation && isAllowedInjection(context, hfs, slot, annotation)) classify(original.type === "TSParameterProperty" && param.type === "Identifier" ? param.name : null, annotation)
                }
                for (const member of node.body.body) {
                    if (member.type !== "PropertyDefinition" || !(member.decorators ?? []).some((decorator) => isInjectorDecorator(context, decorator))) continue
                    const annotation = member.typeAnnotation?.typeAnnotation
                    if (annotation && isAllowedInjection(context, hfs, slot, annotation)) classify(member.key.type === "Identifier" ? member.key.name : null, annotation)
                }
                const handlers = handlerMethods(context, node, slot)
                if (handlers.length === 0) return
                for (const method of node.body.body) {
                    if (method.type !== "MethodDefinition" || method.kind !== "method" || !method.value.body) continue
                    walk(method.value.body, (child) => {
                        if (DECISION_NODES.has(child.type)) {
                            context.report({ node: child, messageId: "branch", data: { what: child.type === "LogicalExpression" ? child.operator : child.type.replace(/(Statement|Expression)$/, "").toLowerCase() } })
                            return
                        }
                        if (child.type !== "CallExpression") return
                        const callee = child.callee
                        const member = callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier" ? callee : null
                        const allowed = (member !== null && member.property.name === "execute" && isBus(context, member.object))
                            || (member !== null && isThisMember(member.object, locales))
                            || isMapper(callee)
                            || isUnwrapOutcome(callee)
                        if (!allowed) context.report({ node: child, messageId: "call", data: { what: sourceCode.getText(callee) } })
                    })
                }
                for (const method of handlers) {
                    const count = dispatchesOf(context, method)
                    const name = method.key.type === "Identifier" ? method.key.name : "this handler"
                    if (count === 0) context.report({ node: method.key, messageId: "none", data: { name } })
                    else if (count > 1) context.report({ node: method.key, messageId: "many", data: { name, count: String(count) } })
                    else if ((method.decorators ?? []).some((decorator) => isRouteDecorator(context, decorator))) {
                        let returns = false
                        walk(method.value.body, (child) => {
                            if (child.type === "ReturnStatement" && child.argument) returns = true
                        }, { intoFunctions: false })
                        if (!returns) context.report({ node: method.key, messageId: "noReturn", data: { name } })
                    }
                }
            },
        }
    },
}

// -- no-response-envelope ----------------------------------------------------------------------------------------

/** True when a class of this repository has an `intercept` that returns `map(...)` from rxjs over the handled response. */
const interceptorMapsResponse = (context: Context, argument: TSESTree.CallExpressionArgument): boolean => {
    const { checker, toTs, program } = typed(context)
    const callee = argument.type === "NewExpression" ? argument.callee : argument
    if (callee.type !== "Identifier") return false
    let symbol = checker.getSymbolAtLocation(toTs(callee))
    if (symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0) symbol = checker.getAliasedSymbol(symbol)
    const declaration = (declarationsOf(symbol)).find((candidate): candidate is ts.ClassDeclaration => ts.isClassDeclaration(candidate) && !program.isSourceFileFromExternalLibrary(sourceFileOf(candidate)) && !program.isSourceFileDefaultLibrary(sourceFileOf(candidate)))
    const intercept = declaration?.members.find((member) => ts.isMethodDeclaration(member) && member.name.getText() === "intercept")
    if (!intercept) return false
    let mapped = false
    const visit = (node: ts.Node): void => {
        if (mapped) return
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && importedFromRxjs(checker, node.expression)) mapped = true
        ts.forEachChild(node, visit)
    }
    visit(intercept)
    return mapped
}

/** True when an identifier is bound by an import of `rxjs` (or `rxjs/operators`) whose exported name is `map`. */
const importedFromRxjs = (checker: ts.TypeChecker, identifier: ts.Identifier): boolean => {
    const symbol = checker.getSymbolAtLocation(identifier)
    const declaration = declarationsOf(symbol)[0]
    if (!declaration || !ts.isImportSpecifier(declaration)) return false
    const imported = (declaration.propertyName ?? declaration.name).text
    const module = ts.findAncestor(declaration, ts.isImportDeclaration)?.moduleSpecifier
    return imported === "map" && module !== undefined && ts.isStringLiteral(module) && (module.text === "rxjs" || module.text.startsWith("rxjs/"))
}

/** The expression a return statement hands back, without `await`, casts and parentheses. */
const returned = (expression: TSESTree.Expression | null | undefined): TSESTree.Expression | null | undefined => {
    let current = expression
    while (current && (current.type === "AwaitExpression" || current.type === "TSAsExpression" || current.type === "TSSatisfiesExpression" || current.type === "TSNonNullExpression")) current = current.type === "AwaitExpression" ? current.argument : current.expression
    return current
}

/** No response envelope: a door returns its typed payload and failures travel as GraphQL errors. */
export const noResponseEnvelope: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "No `{ success, data }` response envelope: no mapping interceptor, no envelope literal." },
        schema: [],
        messages: {
            interceptor: "This interceptor maps the response (`map(...)` over the handled stream), which is an envelope by another name. Remove it: the transport returns the payload the handler produced.",
            literal: "This door returns an object with `success` and `data`. Return the typed payload itself; a refusal is an error, not a flag.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const slot = hfs.slotOf(context.filename)
        const transport = isTransportSlot(slot)
        if (!transport) return {}
        return {
            Decorator(node) {
                if (!isImportedFrom(context, decoratorCallee(node), "@nestjs/common", "UseInterceptors")) return
                for (const argument of decoratorArguments(node)) if (interceptorMapsResponse(context, argument)) context.report({ node: argument, messageId: "interceptor" })
            },
            ReturnStatement(node) {
                let owner: Node | undefined = node.parent
                while (owner && owner.type !== "FunctionExpression" && owner.type !== "ArrowFunctionExpression" && owner.type !== "FunctionDeclaration") owner = owner.parent
                if (owner?.parent?.type !== "MethodDefinition") return
                const value = returned(node.argument)
                if (value?.type !== "ObjectExpression") return
                const keys = new Set(value.properties.map((property) => (property.type === "Property" && !property.computed && property.key.type === "Identifier" ? property.key.name : property.type === "Property" && property.key.type === "Literal" ? String(property.key.value) : null)))
                if (keys.has("success") && keys.has("data")) context.report({ node: value, messageId: "literal" })
            },
        }
    },
}

/** True when the type is `unknown` or an object with a string index signature of `unknown`. */
const isUnknownBag = (checker: ts.TypeChecker, type: ts.Type): boolean => {
    if ((type.flags & ts.TypeFlags.Unknown) !== 0) return true
    return checker.getIndexInfosOfType(type).some((info) => (info.type.flags & ts.TypeFlags.Unknown) !== 0)
}

/** No untyped `@Body()` and no `switch (input.operation)` in a door; HFS (`graphql-json-scalar`) judges the JSON scalar. */
export const noGraphqlJson: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A transport file takes no `unknown` body and no `switch (input.operation)` dispatch." },
        schema: [],
        messages: {
            body: "This `@Body()` is typed `unknown` or as a bag of unknowns, so nothing validates it. Declare a request class with validated properties.",
            operation: "`switch` on an `operation` field is a second dispatcher inside one endpoint. Give each operation its own resolver or controller action and its own typed input.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        if (!isTransportSlot(hfs.slotOf(context.filename))) return {}
        const { checker, toTs } = typed(context)
        return {
            MethodDefinition(node) {
                for (const param of node.value.params) {
                    const target = param.type === "AssignmentPattern" ? param.left : param
                    if (!(target.decorators ?? []).some((decorator) => isImportedFrom(context, decoratorCallee(decorator), "@nestjs/common", "Body"))) continue
                    const annotation = "typeAnnotation" in target ? target.typeAnnotation?.typeAnnotation : undefined
                    if (!annotation) continue
                    const tsAnnotation = toTs(annotation)
                    // An annotation maps to a TS type node; the declared map also admits an identifier, read as typeOrigins reads one.
                    if (isUnknownBag(checker, ts.isTypeNode(tsAnnotation) ? checker.getTypeFromTypeNode(tsAnnotation) : checker.getTypeAtLocation(tsAnnotation))) context.report({ node: target, messageId: "body" })
                }
            },
            SwitchStatement(node) {
                const discriminant = node.discriminant
                if (discriminant.type !== "MemberExpression") return
                const key = discriminant.computed ? (discriminant.property.type === "Literal" ? String(discriminant.property.value) : null) : discriminant.property.name
                if (key === "operation") context.report({ node: discriminant, messageId: "operation" })
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "transport-is-thin": transportIsThin,
    "no-response-envelope": noResponseEnvelope,
    "no-graphql-json": noGraphqlJson,
} satisfies Rules

/** Every rule of this law at `error`. */
export const recommended: Recommended = {
    "starci-be/transport-is-thin": "error",
    "starci-be/no-response-envelope": "error",
    "starci-be/no-graphql-json": "error",
}
