/**
 * The rules that hold BE-CONVENTION 1.5 (`be-cqrs-shape` `BE_CQRS_SHAPE`).
 *
 * The application layer is CQRS and nothing else: a typed message (`Command<R>` / `Query<R>` carrying one `params`), a
 * handler that extends the `ICQRSHandler` template and implements `process`, and no use-case class, no forwarder
 * service and no in-process event.
 *
 * Every rule reads its scope from the HFS slot view (`be.feature.application`, `be.transport.*`) and identifies what it
 * judges by its TYPE or by the import that binds it: a handler is a class decorated with `CommandHandler` /
 * `QueryHandler` imported from `@nestjs/cqrs`, its template is the `ICQRSHandler` declared by the `platform/cqrs`
 * capability, a bus is a receiver typed `CommandBus` / `QueryBus`, an entity is a class decorated with `Entity` from
 * `typeorm`. No rule matches a variable name, a class name or a directory spelled in a path pattern.
 */
import ts from "typescript"
import { decoratorCallee, isImportedFrom } from "../lib/import-source.ts"
import { hfsOf } from "../lib/hfs.ts"
import { DECISION_NODES } from "../lib/doors.ts"
import { walk } from "../lib/ast.ts"
import { isTransportSlot } from "../lib/transport-slots.ts"
import { isPackageType, typeOrigins, typed } from "../lib/types.ts"
import { isNode } from "../lib/rule.ts"
import type { TSESTree } from "@typescript-eslint/utils"
import type { Context, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"
import type { HfsView } from "../lib/hfs.ts"
import { declarationsOf, sourceFileOf } from "../lib/foreign.ts"

/** The slot that holds messages and handlers. */
const APPLICATION = "be.feature.application"

/** The package that owns the CQRS types. */
const CQRS_PACKAGE = "@nestjs/cqrs"

/** The base name of a filename. */
const baseName = (filename: string): string => String(filename).replace(/\\/g, "/").split("/").pop() ?? ""

/** A class of either form. */
type ClassNode = TSESTree.ClassDeclaration | TSESTree.ClassExpression

/** Whether an object type is a reference to a generic type (`Set<T>`, `Array<T>`), which carries type arguments. */
const isTypeReference = (type: ts.Type): type is ts.TypeReference =>
    (type.flags & ts.TypeFlags.Object) !== 0 && "objectFlags" in type && typeof type.objectFlags === "number" && (type.objectFlags & ts.ObjectFlags.Reference) !== 0

/** The bus receivers of `@nestjs/cqrs`. */
const isBus = (context: Context, node: Node): boolean => isPackageType(context, node, "CommandBus", CQRS_PACKAGE) || isPackageType(context, node, "QueryBus", CQRS_PACKAGE)

/** True when a declaration file belongs to the capability `capability` of a platform slot. */
const declaredByCapability = (hfs: HfsView, file: string, capability: string): boolean => {
    if (hfs.slotOf(file) !== "be.platform") return false
    const owner = hfs.ownerOf(file)
    return owner !== null && owner.split("/").pop() === capability
}

/** The classes a file declares. */
const classVisitors = (visit: (node: ClassNode) => void) => ({ ClassDeclaration: visit, ClassExpression: visit })

/** The constructor of a class body, or undefined. */
const constructorOf = (node: ClassNode): TSESTree.MethodDefinition | undefined =>
    node.body.body.find((member): member is TSESTree.MethodDefinition => member.type === "MethodDefinition" && member.kind === "constructor")

/** The message kind (`command` / `query`) of a file in the application slot, or null. */
const messageKindOf = (context: Context) => {
    const filename = context.filename
    const name = baseName(filename)
    const kind = name.endsWith(".command.ts") ? "command" : name.endsWith(".query.ts") ? "query" : null
    if (kind === null) return null
    return hfsOf(context).slotOf(filename) === APPLICATION ? kind : null
}

// -- handler-is-thin ---------------------------------------------------------------------------------------------

/** The one collaborator a handler may hold: a domain service (a class named `*Service` declared in a `*.service.ts` file) or a projection (a class declared in a `*.projection.ts` file of slot `be.projections`). */
const isServiceType = (context: Context, hfs: HfsView, annotation: TSESTree.TypeNode): boolean => typeOrigins(context, annotation).some((origin) => origin.module === null
    && ((origin.name.endsWith("Service") && origin.file.endsWith(".service.ts")) || (origin.file.endsWith(".projection.ts") && hfs.slotOf(origin.file) === "be.projections")))

/** One injected member of a class. */
interface InjectedMember {
    readonly report: Node
    readonly param: Node
    readonly name: string | null
    readonly annotation: TSESTree.TypeNode | undefined
}

/** The injected members of a class: constructor parameters and decorated properties, with the type annotation of each. */
const injectedMembers = (node: ClassNode): InjectedMember[] => {
    const members: InjectedMember[] = []
    const constructor = constructorOf(node)
    for (const original of constructor?.value.params ?? []) {
        const param = original.type === "TSParameterProperty" ? original.parameter : original
        members.push({ report: original, param, name: original.type === "TSParameterProperty" && param.type === "Identifier" ? param.name : null, annotation: param.typeAnnotation?.typeAnnotation })
    }
    for (const member of node.body.body) {
        if (member.type !== "PropertyDefinition" || (member.decorators ?? []).length === 0) continue
        members.push({ report: member, param: member, name: member.key.type === "Identifier" ? member.key.name : null, annotation: member.typeAnnotation?.typeAnnotation })
    }
    return members
}

/** The process method whose delegation and branches belong to handler-is-thin. */
export const cqrsProcess = (context: Context, node: ClassNode, slot: string | null): TSESTree.MethodDefinition | undefined => {
    if (slot !== APPLICATION || !node.decorators.some((decorator) => isImportedFrom(context, decoratorCallee(decorator), CQRS_PACKAGE, ["CommandHandler", "QueryHandler"]))) return undefined
    return node.body.body.find((member): member is TSESTree.MethodDefinition => member.type === "MethodDefinition" && member.kind === "method" && member.key.type === "Identifier" && member.key.name === "process")
}

/** A local name can project an input field without evaluating a helper or a business expression. */
const mapsInput = (statement: TSESTree.Statement, inputs: Set<string>): boolean => {
    if (statement.type !== "VariableDeclaration" || statement.kind !== "const") return false
    for (const { id, init } of statement.declarations) {
        if (id.type !== "Identifier" || !init) return false
        let source = init
        while (source.type === "MemberExpression" && !source.computed) {
            if (source.object.type === "Super") return false
            source = source.object
        }
        if (source.type !== "Identifier" || !inputs.has(source.name)) return false
        inputs.add(id.name)
    }
    return true
}

/** A handler maps its input, calls exactly one method of an injected service and returns its result. */
export const handlerIsThin: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A CQRS handler injects only `*Service` classes or projections (and the template's Logger) and its `process` maps input fields before returning one delegated call." },
        schema: [],
        messages: {
            branch: "`{{what}}` is a decision or a loop in a handler. The `process` of a handler only maps its input and returns what one service method answers; every branch belongs in the service, where it is covered by the service spec.",
            body: "`process` of `{{name}}` maps input fields with optional `const` bindings and ends with `return this.<service>.<method>(<mapped input>)` (with or without `await`). Any other statement is logic that no unit spec covers: move it into the service.",
            call: "`process` of `{{name}}` must call exactly one method of an injected `*Service` and return its result: this makes {{count}} call(s), or calls something that is not an injected service.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        if (hfs.slotOf(context.filename) !== APPLICATION) return {}
        return classVisitors((node) => {
            const method = cqrsProcess(context, node, APPLICATION)
            const body = method?.value.body
            if (!method || !body) return
            const name = node.id?.name ?? "this handler"
            const services = new Set<string>()
            for (const injected of injectedMembers(node)) {
                if (injected.annotation && injected.name !== null && isServiceType(context, hfs, injected.annotation)) services.add(injected.name)
            }
            let calls = 0
            let branched = false
            walk(body, (child) => {
                if (DECISION_NODES.has(child.type)) {
                    branched = true
                    context.report({ node: child, messageId: "branch", data: { what: child.type === "LogicalExpression" ? child.operator : child.type.replace(/(Statement|Expression)$/, "").toLowerCase() } })
                } else if (child.type === "CallExpression") calls += 1
            })
            if (branched) return
            const inputs = new Set(method.value.params.flatMap((param) => param.type === "Identifier" ? [param.name] : []))
            const last = body.body.at(-1)
            const only = last?.type === "ReturnStatement" && body.body.slice(0, -1).every((statement) => mapsInput(statement, inputs)) ? last.argument : null
            if (only === null) {
                context.report({ node: method.key, messageId: "body", data: { name } })
                return
            }
            const call = only.type === "AwaitExpression" ? only.argument : only
            const callee = call.type === "CallExpression" ? call.callee : null
            const onService = callee?.type === "MemberExpression" && !callee.computed && callee.object.type === "MemberExpression" && !callee.object.computed && callee.object.object.type === "ThisExpression" && callee.object.property.type === "Identifier" && services.has(callee.object.property.name)
            if (calls !== 1 || !onService) context.report({ node: method.key, messageId: "call", data: { name, count: String(calls) } })
        })
    },
}

// -- execute-params-shape ----------------------------------------------------------------------------------------

/** True for a class declaration decorated with `Entity` from `typeorm`. */
const isEntityClass = (checker: ts.TypeChecker, declaration: ts.Declaration): boolean => {
    if (!ts.isClassDeclaration(declaration)) return false
    return (ts.getDecorators(declaration) ?? []).some((decorator) => {
        const call = ts.isCallExpression(decorator.expression) ? decorator.expression.expression : decorator.expression
        if (!ts.isIdentifier(call)) return false
        let symbol = checker.getSymbolAtLocation(call)
        if (symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0) symbol = checker.getAliasedSymbol(symbol)
        return symbol?.getName() === "Entity" && (declarationsOf(symbol)).some((entity) => /\/node_modules\/typeorm\//.test(sourceFileOf(entity).fileName.replace(/\\/g, "/")))
    })
}

/** The name of an `@Entity` class reachable from `root` through properties, index signatures, unions and type arguments, or null. */
const reachableEntity = (context: Context, root: ts.Type): string | null => {
    const { checker, program } = typed(context)
    const seen = new Set<ts.Type>()
    const stack: ts.Type[] = [root]
    let steps = 0
    while (stack.length > 0 && steps < 4000) {
        steps += 1
        const type = stack.pop()
        if (type === undefined) break
        if (seen.has(type)) continue
        seen.add(type)
        if (type.isUnionOrIntersection()) {
            stack.push(...type.types)
            continue
        }
        if (isTypeReference(type)) stack.push(...checker.getTypeArguments(type))
        const symbol = type.getSymbol() ?? type.aliasSymbol
        const declarations = declarationsOf(symbol)
        const entity = declarations.find((declaration) => isEntityClass(checker, declaration))
        if (entity && symbol) return symbol.getName()
        const own = declarations.some((declaration) => {
            const file = sourceFileOf(declaration)
            return !program.isSourceFileFromExternalLibrary(file) && !program.isSourceFileDefaultLibrary(file)
        })
        if (!own) continue
        for (const property of checker.getPropertiesOfType(type)) stack.push(checker.getTypeOfSymbol(property))
        for (const info of checker.getIndexInfosOfType(type)) stack.push(info.type)
    }
    return null
}

/** True when a type annotation is a reference to the `ExecuteParams` or `PublicExecuteParams` that `platform/cqrs` declares (the symbol the name resolves to, so a local alias or lookalike is not it). */
const namesPlatformParams = (context: Context, hfs: HfsView, annotation: TSESTree.TypeNode): annotation is TSESTree.TSTypeReference => {
    if (annotation.type !== "TSTypeReference") return false
    const { checker, toTs } = typed(context)
    let symbol = checker.getSymbolAtLocation(toTs(annotation.typeName))
    if (symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0) symbol = checker.getAliasedSymbol(symbol)
    if (!symbol || (symbol.getName() !== "ExecuteParams" && symbol.getName() !== "PublicExecuteParams")) return false
    return (declarationsOf(symbol)).some((declaration) => declaredByCapability(hfs, sourceFileOf(declaration).fileName, "cqrs"))
}

/** A message's `params` is `ExecuteParams<X>` / `PublicExecuteParams<X>` of `platform/cqrs` and X holds no entity. */
export const executeParamsShape: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A message's `params` is `ExecuteParams<X>` or `PublicExecuteParams<X>` from `platform/cqrs`, and no entity is reachable from X." },
        schema: [],
        messages: {
            shape: "The `params` of `{{name}}` must be typed `ExecuteParams<Request>` (authenticated) or `PublicExecuteParams<Request>` (`@Public`) from `platform/cqrs`. The type states whether the door is public; a hand-written shape or an optional principal hides that.",
            entity: "`{{name}}` carries the ORM entity `{{entity}}` in its params. Entities never travel in a message: map the transport input to a plain request type and let the handler load the entity.",
        },
    },
    create(context) {
        if (messageKindOf(context) === null) return {}
        const hfs = hfsOf(context)
        return classVisitors((node) => {
            const name = node.id?.name ?? "this message"
            const constructor = constructorOf(node)
            const param = constructor?.value.params[0]
            const annotation = (param?.type === "TSParameterProperty" ? param.parameter : param)?.typeAnnotation?.typeAnnotation
            if (!annotation) return
            if (!namesPlatformParams(context, hfs, annotation)) {
                context.report({ node: annotation, messageId: "shape", data: { name } })
                return
            }
            const argument = annotation.typeArguments?.params[0]
            if (!argument) return
            const { checker, toTs } = typed(context)
            const tsArgument = toTs(argument)
            // A type argument maps to a TS type node; the declared map also admits an identifier, read as typeOrigins reads one.
            const entity = reachableEntity(context, ts.isTypeNode(tsArgument) ? checker.getTypeFromTypeNode(tsArgument) : checker.getTypeAtLocation(tsArgument))
            if (entity !== null) context.report({ node: argument, messageId: "entity", data: { name, entity } })
        })
    },
}

// -- no-use-case -------------------------------------------------------------------------------------------------

/** True when every method body of the class is `return this.<bus>.execute(...)` (at least one method). */
const isForwarder = (context: Context, node: TSESTree.ClassDeclaration): boolean => {
    const methods = node.body.body.filter((member): member is TSESTree.MethodDefinition => member.type === "MethodDefinition" && member.kind === "method")
    if (methods.length === 0) return false
    return methods.every((method) => {
        const statements = method.value.body?.body ?? []
        const [statement] = statements
        if (statements.length !== 1 || statement?.type !== "ReturnStatement") return false
        const call = statement.argument?.type === "AwaitExpression" ? statement.argument.argument : statement.argument
        return call?.type === "CallExpression" && call.callee.type === "MemberExpression" && !call.callee.computed && call.callee.property.type === "Identifier" && call.callee.property.name === "execute" && isBus(context, call.callee.object)
    })
}

/** No use-case class and no forwarder service: the transport dispatches on the bus itself. */
export const noUseCase: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "The application layer has no `*.use-case.ts`, no `*UseCase` class and no forwarder `<op>.service.ts`." },
        schema: [],
        messages: {
            forwarder: "`{{name}}` only forwards to a bus. A forwarder service is indirection with no decision in it: inject the bus in the resolver, controller or consumer and call `execute(new Message(...))` there, then delete this file.",
        },
    },
    create(context) {
        const slot = hfsOf(context).slotOf(context.filename)
        if ((slot !== APPLICATION && !isTransportSlot(slot)) || !baseName(context.filename).endsWith(".service.ts")) return {}
        return {
            ClassDeclaration(node) {
                if (isForwarder(context, node)) context.report({ node: node.id ?? node, messageId: "forwarder", data: { name: node.id?.name ?? "this service" } })
            },
        }
    },
}

/** The methods that register a subscriber on a collection. */
const REGISTER_METHODS = new Set(["add", "push", "unshift", "set"])

/** True for a type that is a function: it has a call signature and no construct signature. */
const isFunctionType = (type: ts.Type): boolean => type.getCallSignatures().length > 0 && type.getConstructSignatures().length === 0

/** True when a collection type (Set, Array, Map) holds functions. */
const holdsFunctions = (checker: ts.TypeChecker, type: ts.Type): boolean => {
    const symbolName = type.getSymbol()?.getName()
    if (!["Set", "Array", "ReadonlyArray", "Map", "WeakSet"].includes(symbolName ?? "")) return false
    // A collection type that is not a generic reference has no type arguments: the checker answers [] for it.
    if (!isTypeReference(type)) return false
    const args = checker.getTypeArguments(type)
    const last = args[args.length - 1]
    return args.length > 0 && last !== undefined && isFunctionType(last)
}

/** No in-process events: a side effect that must happen anyway is an event published through the bus. */
export const noEventBus: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "`EventBus`, `@EventsHandler`, `IEventHandler` and `@nestjs/event-emitter` are not used." },
        schema: [],
        messages: {
            registry: "`{{name}}` stores callbacks that other code registers and this class later calls: a hand-rolled listener list is an in-process event bus. Publish an event with `eventBus.publish(event, tx)` in the transaction and consume it in `transport/message/` instead.",
        },
    },
    create(context) {
        const { checker, toTs } = typed(context)
        /** Collects, per class, the functions-collection properties and the registrations made on them. */
        const checkClass = (classNode: ClassNode) => {
            const collections = new Map<string, TSESTree.Identifier>()
            for (const member of classNode.body.body) {
                if (member.type !== "PropertyDefinition" || member.computed || member.key.type !== "Identifier") continue
                const tsKey = toTs(member.key)
                if (tsKey && holdsFunctions(checker, checker.getTypeAtLocation(tsKey))) collections.set(member.key.name, member.key)
            }
            if (collections.size === 0) return
            const registered = new Set<string>()
            const visit = (node: unknown): void => {
                if (!isNode(node)) return
                if (node.type === "CallExpression" && node.callee.type === "MemberExpression" && !node.callee.computed && node.callee.property.type === "Identifier" && REGISTER_METHODS.has(node.callee.property.name)) {
                    const holder = node.callee.object
                    if (holder.type === "MemberExpression" && holder.object.type === "ThisExpression" && !holder.computed && holder.property.type === "Identifier" && collections.has(holder.property.name)) {
                        const callback = node.arguments[node.arguments.length - 1]
                        const tsCallback = callback ? toTs(callback) : null
                        if (tsCallback && isFunctionType(checker.getTypeAtLocation(tsCallback)) && callback?.type === "Identifier") registered.add(holder.property.name)
                    }
                }
                for (const key of Object.keys(node)) {
                    if (key === "parent") continue
                    const value: unknown = Reflect.get(node, key)
                    if (Array.isArray(value)) {
                        const children: unknown[] = value
                        for (const child of children) visit(child)
                    } else if (isNode(value)) visit(value)
                }
            }
            visit(classNode.body)
            for (const name of registered) {
                const key = collections.get(name)
                if (key) context.report({ node: key, messageId: "registry", data: { name } })
            }
        }
        return {
            ClassDeclaration(node) { checkClass(node) },
            ClassExpression(node) { checkClass(node) },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "handler-is-thin": handlerIsThin,
    "execute-params-shape": executeParamsShape,
    "no-use-case": noUseCase,
    "no-event-bus": noEventBus,
} satisfies Rules

/** Every rule of this law at `error`. */
export const recommended: Recommended = {
    "starci-be/handler-is-thin": "error",
    "starci-be/execute-params-shape": "error",
    "starci-be/no-use-case": "error",
    "starci-be/no-event-bus": "error",
}
