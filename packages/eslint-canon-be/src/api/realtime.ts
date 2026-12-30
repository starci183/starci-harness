/**
 * The rules that hold the realtime kind (`be-realtime-shape` `BE_REALTIME_SHAPE`, `be-realtime-writes` `BE_REALTIME_WRITES`, `be-realtime-topic-scope` `BE_REALTIME_TOPIC_SCOPE`).
 *
 * A realtime door (`src/features/realtime/<channel>/transport/websocket/<channel>.gateway.ts` for a socket, `transport/graphql/<x>.subscription.ts` for a GraphQL
 * subscription, `transport/sse/<channel>.controller.ts` for server-sent events, slot `be.feature.realtime`) READS and PUSHES. It never writes: the push is fed by a reactor that calls the `RealtimeHub`
 * of `platform/realtime`, and the door only subscribes a client to a topic of that hub.
 *
 *   - `realtime-topic-scope` (`be-realtime-topic-scope`): the topic passed to `hub.subscribe` (or `hub.stream`, the SSE form) is built from the principal parameter of the handler
 *     (`@CurrentPrincipal()` of `domain/identity`, or `Principal` of `platform/cqrs` for a push-only stream), so a client
 *     can only listen to what the principal owns; a call to a stream read service passes that principal, which builds the topic the same
 *     way. A `Last-Event-ID` header only picks where the replay resumes inside that topic.
 *
 * What a receiver is comes from its TYPE, what a decorator is from the import that binds it, and where a parameter comes
 * from from the declaration its name resolves to. No rule here tests a path pattern or a variable name.
 */
import { walk } from "../lib/ast.ts"
import { aliasTarget, callsOf, hasClassDecorator, methodsDecoratedBy, parametersOf } from "../lib/doors.ts"
import { hfsOf } from "../lib/hfs.ts"
import { decoratorCallee } from "../lib/import-source.ts"
import { baseName, isJobFollowType, isOwnedType, JOB_FOLLOW_CALLS, ownerNameOf } from "../lib/ports.ts"
import { originsOfType, typed } from "../lib/types.ts"
import ts from "typescript"
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import type { ClassNode, MethodCall } from "../lib/doors.ts"
import type { Context, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"
import type { HfsView } from "../lib/hfs.ts"
import { declarationsOf, sourceFileOf } from "../lib/foreign.ts"

/** One parameter of a handler method, as `parametersOf` unwraps it. */
type Parameter = ReturnType<typeof parametersOf>[number]

/** The slot of realtime doors. */
const DOOR_SLOTS = new Set(["be.feature.realtime.graphql", "be.feature.realtime.websocket", "be.feature.realtime.sse"])

/** The `RealtimeHub` port of `platform/realtime`. */
const isHubType = (context: Context, node: Node): boolean => isOwnedType(context, node, { name: "RealtimeHub", capability: "realtime", tier: "platform" })

/** The slot of server-sent-event doors, the only door kind that may call a stream read service. */
const SSE_SLOT = "be.feature.realtime.sse"

/** The tiers a stream read service lives in: the platform capability that owns the stream, or the domain capability that does. */
const STREAM_SERVICE_TIERS = new Set(["platform", "domain"])

/** The package and class of the stream a read service answers. */
const OBSERVABLE_PACKAGE = "rxjs"
const OBSERVABLE = "Observable"

/** True when a TypeScript member is declared private or protected: not part of a class's public surface. */
const isHidden = (symbol: ts.Symbol): boolean => (declarationsOf(symbol)).some((declaration) => (ts.getCombinedModifierFlags(declaration) & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) !== 0)

/** True when what a method answers, awaited, is an rxjs `Observable` in every member of a union. */
const answersStream = (checker: ts.TypeChecker, answered: ts.Type): boolean => {
    const awaited = checker.getAwaitedType(answered) ?? answered
    const parts = awaited.isUnion() ? awaited.types : [awaited]
    return parts.every((part) => originsOfType(checker, part).some((origin) => origin.module === OBSERVABLE_PACKAGE && origin.name === OBSERVABLE))
}

/**
 * True when the node's type is a stream read service: declared in the repository by a platform or domain capability, with at least one
 * public method and every public method answering an rxjs `Observable` or a `Promise` of one (the reader's right is checked before the stream
 * opens: Nest awaits an `@Sse` result before it sends anything). What the class IS comes from its type, never its name.
 */
const isStreamReadService = (context: Context, hfs: HfsView, node: Node): boolean => {
    // The follow service of `@starci/jobs` reads the job rows and streams them; it answers a Promise, so a refusal comes before the response.
    if (isJobFollowType(context, node)) return true
    const { checker, toTs } = typed(context)
    const tsNode = toTs(node)
    if (!tsNode) return false
    const type = ts.isTypeNode(tsNode) ? checker.getTypeFromTypeNode(tsNode) : checker.getTypeAtLocation(tsNode)
    if (!originsOfType(checker, type).some((origin) => origin.module === null && STREAM_SERVICE_TIERS.has(hfs.tierOf(origin.file) ?? ""))) return false
    const methods = type.getProperties().filter((symbol) => (symbol.flags & ts.SymbolFlags.Method) !== 0 && !isHidden(symbol))
    return methods.length > 0 && methods.every((method) => {
        const signatures = checker.getTypeOfSymbolAtLocation(method, tsNode).getCallSignatures()
        return signatures.length > 0 && signatures.every((signature) => answersStream(checker, checker.getReturnTypeOfSignature(signature)))
    })
}

/** The plain HTTP route decorators of `@nestjs/common`: an SSE controller carries none of them, its one route is `@Sse`. */
const HTTP_ROUTES = ["Get", "Post", "Put", "Patch", "Delete", "All", "Options", "Head"] as const

/** The decorators that make a class a door of one kind of realtime file, by file role. */
const ROLES = {
    gateway: { classDecorator: ["@nestjs/websockets", "WebSocketGateway"], operation: ["@nestjs/websockets", "SubscribeMessage"], foreign: [["@nestjs/graphql", ["Query", "Mutation", "ResolveField", "Subscription"]], ["@nestjs/common", ["Controller"]]] },
    subscription: { classDecorator: ["@nestjs/graphql", "Resolver"], operation: ["@nestjs/graphql", "Subscription"], foreign: [["@nestjs/graphql", ["Query", "Mutation", "ResolveField"]], ["@nestjs/websockets", ["WebSocketGateway", "SubscribeMessage"]], ["@nestjs/common", ["Controller"]]] },
    controller: { classDecorator: ["@nestjs/common", "Controller"], operation: ["@nestjs/common", "Sse"], foreign: [["@nestjs/graphql", ["Query", "Mutation", "ResolveField", "Subscription", "Resolver"]], ["@nestjs/websockets", ["WebSocketGateway", "SubscribeMessage"]], ["@nestjs/common", HTTP_ROUTES]] },
} as const

/** A realtime file role: a key of `ROLES`. */
type Role = keyof typeof ROLES

/** Whether a captured file role is one of `ROLES`. */
const isRole = (value: string | undefined): value is Role => value === "gateway" || value === "subscription" || value === "controller"

/** The role (`gateway`, `subscription` or `controller`) a realtime file name carries, or null. */
const roleOf = (filename: string): Role | null => {
    const found = /\.(gateway|subscription|controller)\.ts$/.exec(baseName(filename))?.[1]
    return isRole(found) ? found : null
}

/** The framework supplies this server property; no inbound message supplies a stream's principal. */
const hasSocketServer = (context: Context, node: ClassNode): boolean => node.body.body.some((member) =>
    member.type === "PropertyDefinition" && hasClassDecorator(context, member, "@nestjs/websockets", "WebSocketServer"))

/** The authenticated principal port the socket middleware passes to a push-only stream. */
const isStreamPrincipal = (context: Context, param: Node): boolean => isOwnedType(context, param, { name: "Principal", capability: "cqrs", tier: "platform" })

/** The hub calls that open a client's stream: `subscribe` (an async iterable of frames) and `stream` (server-sent events), including those inside closures. */
const OPENING_CALLS = new Set(["subscribe", "stream"])
const hubSubscriptions = (context: Context, method: TSESTree.MethodDefinition): MethodCall[] => callsOf(method).filter(({ receiver, method: called }) =>
    called !== null && OPENING_CALLS.has(called) && receiver !== null && isHubType(context, receiver))

/** The nonstatic methods a push-only gateway uses to feed its socket server. */
const streamMethods = (context: Context, node: ClassNode): TSESTree.MethodDefinition[] => {
    if (!hasSocketServer(context, node)) return []
    return node.body.body.filter((member): member is TSESTree.MethodDefinition => member.type === "MethodDefinition" && member.kind === "method" && !member.static
        && hubSubscriptions(context, member).length > 0)
}

/** True when the parameter carries `@CurrentPrincipal()` declared by `domain/identity`, judged by the declaration the decorator resolves to. */
const isPrincipalParameter = (context: Context, hfs: HfsView, param: Parameter): boolean =>
    (param.decorators ?? []).some((decorator) => {
        const callee = decoratorCallee(decorator)
        if (callee?.type !== "Identifier") return false
        const symbol = aliasTarget(context, callee)
        return symbol?.getName() === "CurrentPrincipal" && (declarationsOf(symbol)).some((declaration) => ownerNameOf(hfs, sourceFileOf(declaration).fileName) === "identity" && hfs.tierOf(sourceFileOf(declaration).fileName) === "domain")
    })

/** True when the identifier resolves to one of the `names` (parameters of the handler). */
const resolvesTo = (context: Context, identifier: TSESTree.Identifier, parameters: ReadonlySet<Node>): boolean => {
    for (let scope: TSESLint.Scope.Scope | null = context.sourceCode.getScope(identifier); scope; scope = scope.upper) {
        const variable = scope.set.get(identifier.name)
        if (!variable) continue
        return variable.defs.some((definition) => definition.type === "Parameter" && parameters.has(definition.name))
    }
    return false
}

/** A method's principal parameters, declared by the identity decorator or the push stream's platform type. */
const principalParameters = (context: Context, hfs: HfsView, method: TSESTree.MethodDefinition, push: boolean): Set<Node> => {
    const principals = new Set<Node>()
    for (const param of parametersOf(method)) {
        if (!isPrincipalParameter(context, hfs, param) && !(push && isStreamPrincipal(context, param))) continue
        const target = param.type === "AssignmentPattern" ? param.left : param
        if (target.type === "Identifier") principals.add(target)
    }
    return principals
}

/** The hub topic must use the method's principal declaration rather than a shadowing identifier. */
const checkMethodTopics = (context: Context, hfs: HfsView, method: TSESTree.MethodDefinition, push: boolean): void => {
    const principals = principalParameters(context, hfs, method, push)
    for (const { call } of hubSubscriptions(context, method)) {
        let scoped = false
        walk(call.arguments[0], (child) => {
            if (child.type === "Identifier" && resolvesTo(context, child, principals)) scoped = true
        })
        if (!scoped) context.report({ node: call, messageId: "scope" })
    }
    if (hfs.slotOf(context.filename) !== SSE_SLOT) return
    for (const { call, receiver } of callsOf(method)) {
        if (receiver === null || isHubType(context, receiver) || !isStreamReadService(context, hfs, receiver)) continue
        const passed = call.arguments.some((argument) => {
            let scoped = false
            walk(argument, (child) => {
                if (child.type === "Identifier" && resolvesTo(context, child, principals)) scoped = true
            })
            return scoped
        })
        if (!passed) context.report({ node: call, messageId: "serviceScope" })
    }
}

/** The decorators of a parameter that hand the handler what the client sent. */
const CLIENT_INPUT = new Set(["Body", "Headers", "Param", "Query", "Req", "Request"])

/** True when the identifier is a parameter the app's own decorator fills (`@WorkspaceId()`): no decorator of a package, and no client input. */
const isOwnDecorated = (context: Context, identifier: TSESTree.Identifier, method: TSESTree.MethodDefinition): boolean => parametersOf(method).some((param) => {
    const target = param.type === "AssignmentPattern" ? param.left : param
    if (target.type !== "Identifier" || !resolvesTo(context, identifier, new Set<Node>([target]))) return false
    const decorators = param.decorators ?? []
    return decorators.length > 0 && decorators.every((decorator) => {
        const callee = decoratorCallee(decorator)
        if (callee?.type !== "Identifier" || CLIENT_INPUT.has(callee.name)) return false
        const declarations = declarationsOf(aliasTarget(context, callee))
        return declarations.length > 0 && declarations.every((declaration) => !sourceFileOf(declaration).fileName.includes("/node_modules/"))
    })
})

/** A call of the job follow service acts for the authenticated principal, and names an owner no client chose. */
const checkFollowRequests = (context: Context, hfs: HfsView, method: TSESTree.MethodDefinition): void => {
    const principals = principalParameters(context, hfs, method, false)
    const isPrincipal = (node: Node | undefined): boolean => node?.type === "Identifier" && resolvesTo(context, node, principals)
    for (const { call, receiver, method: called } of callsOf(method)) {
        if (receiver === null || called === null || !JOB_FOLLOW_CALLS.has(called) || !isJobFollowType(context, receiver)) continue
        const [request] = call.arguments
        const members = request?.type === "ObjectExpression" ? request.properties : []
        const valueOf = (name: string): Node | undefined => {
            for (const member of members) {
                if (member.type === "Property" && !member.computed && member.key.type === "Identifier" && member.key.name === name) return member.value
            }
            return undefined
        }
        const owner = valueOf("principalId")
        const ownerIsServers = (owner?.type === "MemberExpression" && !owner.computed && owner.property.type === "Identifier" && owner.property.name === "id" && isPrincipal(owner.object))
            || (owner?.type === "Identifier" && isOwnDecorated(context, owner, method))
        if (members.some((member) => member.type === "SpreadElement") || !isPrincipal(valueOf("caller")) || !ownerIsServers) context.report({ node: call, messageId: "followScope" })
    }
}

/** The topic a client subscribes to is built from the principal the handler receives. */
export const realtimeTopicScope: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "The topic passed to `RealtimeHub.subscribe` is built from the handler's `@CurrentPrincipal()` parameter or the push-only stream's platform `Principal` parameter." },
        schema: [],
        messages: {
            followScope: "This call of the job follow service takes its identity from the wrong place. Write the request as an object literal: `caller` is the `@CurrentPrincipal()` parameter, and `principalId` is `principal.id` or a parameter filled by a decorator of the app (`@WorkspaceId()`), never a value of the query, the body, a path or a header. Only `roots` comes from the client.",
            serviceScope: "The call to the stream read service does not pass the principal. A realtime handler takes `@CurrentPrincipal() principal` and hands it to the service (`this.stream.open(principal, ...)`), which builds the principal-first topic and checks membership before it reads anything; a call that takes only a client selector is a leak.",
            scope: "The topic of this `subscribe` is not built from the principal. A realtime handler takes `@CurrentPrincipal() principal`, or a push-only stream takes the platform `Principal`, and subscribes to a topic made from `principal.id` (plus any verified id), so one client cannot listen to another's channel. A topic taken only from client input is a leak.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const role = roleOf(context.filename)
        if (!DOOR_SLOTS.has(hfs.slotOf(context.filename) ?? "") || role === null) return {}
        const [source, name] = ROLES[role].operation
        return {
            ClassDeclaration(node) {
                const handlers = methodsDecoratedBy(context, node, source, name)
                for (const method of handlers) {
                    checkMethodTopics(context, hfs, method, false)
                    checkFollowRequests(context, hfs, method)
                }
                if (role !== "gateway") return
                for (const method of streamMethods(context, node)) {
                    if (!handlers.includes(method)) checkMethodTopics(context, hfs, method, true)
                }
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "realtime-topic-scope": realtimeTopicScope,
} satisfies Rules

/** Every rule of this law at `error`. */
export const recommended: Recommended = {
    "starci-be/realtime-topic-scope": "error",
}
