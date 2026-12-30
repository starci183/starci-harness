/**
 * The rules that hold the webhook kind (`be-webhook-shape` `BE_WEBHOOK_SHAPE`, `be-webhook-unverified` `BE_WEBHOOK_UNVERIFIED`).
 *
 * A provider webhook (`src/features/webhooks/<provider>/transport/http/<provider>.webhook.ts`, slot `be.feature.webhooks.http`) is a signed intake door. It
 * proves the delivery came from the provider, then hands it to exactly ONE domain intake method, which records it and
 * records the inbox delivery inside its own transaction. A reactor or job consumes it and dispatches the command. The door
 * writes nothing and decides nothing:
 *
 *   - `webhook-shape` (`be-webhook-shape`): the handler of a door has no
 *     branch, loop or `try`, makes one domain intake call, optionally preceded by a declared domain verifier, and returns nothing or
 *     its own exported literal `PROVIDER_ACK` or the declared combined intake result. An optional signed `@Get` verifies and echoes only the domain verifier result.
 *     A single declared domain method may verify and intake internally, using per-connection secrets.
 *   - `webhook-verify-first` (`be-webhook-unverified`): the first statement is the unconditional shared or declared domain proof call, so no path reaches the
 *     intake with an unproven delivery.
 *
 * The place and the declarations of a door (one controller, its routes, what it injects, its public reason, and where signed
 * metadata may stand) are judged by HFS (`webhook-door`, `webhook-signature-scope`).
 *
 * What a receiver is comes from its TYPE (where the class is declared); what a decorator is comes from the import that binds it.
 * No rule here tests a directory spelled in a path pattern or a variable name.
 */
import ts from "typescript"
import { walk } from "../lib/ast.ts"
import { callsOf, decoratorsFrom, hasClassDecorator, methodsDecoratedBy } from "../lib/doors.ts"
import { hfsOf } from "../lib/hfs.ts"
import { decoratorCallee, isImportedFrom } from "../lib/import-source.ts"
import { baseName } from "../lib/ports.ts"
import { childNode, resolvedSymbol } from "../lib/types.ts"
import { isProviderAcknowledgement } from "../lib/webhook-ack.ts"
import { webhookForbiddenReferences, webhookIntakeDispatchesCommand } from "../lib/webhook-handoff.ts"
import { firstWebhookChallenge, firstWebhookVerification, verifiedReply, isWebhookChallengeReturn, isWebhookDomainServiceType as isDomainServiceType, isWebhookSignatureType as isSignatureType } from "../lib/webhook-verifiers.ts"
import { webhookInboxKey } from "../lib/webhook-handoff-inbox.ts"
import { webhookIntakeProcessesDelivery } from "../lib/webhook-handoff-intake.ts"
import type { TSESTree } from "@typescript-eslint/utils"
import type { ClassNode, MethodCall } from "../lib/doors.ts"
import type { Context, Recommended, RuleModule, Rules } from "../lib/rule.ts"
import type { HfsView } from "../lib/hfs.ts"
import { declarationsOf } from "../lib/foreign.ts"

/** The slot of provider webhook doors. */
const SLOT = "be.feature.webhooks.http"

/** One POST intake and, optionally, one GET subscription challenge are the only webhook routes. */
const HTTP_VERBS = ["Get", "Post", "Put", "Patch", "Delete", "All", "Options", "Head"]

/** Statements and expressions that are a decision or a repetition: none of them belongs in a door. */
const DECISION_NODES = new Set(["IfStatement", "SwitchStatement", "ConditionalExpression", "LogicalExpression", "ForStatement", "ForInStatement", "ForOfStatement", "WhileStatement", "DoWhileStatement", "TryStatement", "ThrowStatement"])

/** The `@Controller` classes of a webhook file, with their handler methods. */
const doorsOf = (context: Context, program: TSESTree.Program): TSESTree.ClassDeclaration[] => {
    const doors: TSESTree.ClassDeclaration[] = []
    walk(program, (node) => {
        if (node.type !== "ClassDeclaration") return
        if (hasClassDecorator(context, node, "@nestjs/common", "Controller")) doors.push(node)
    })
    return doors
}

/** The route methods of a controller: every method carrying an HTTP verb decorator. */
const routeMethods = (context: Context, controller: ClassNode): TSESTree.MethodDefinition[] => methodsDecoratedBy(context, controller, "@nestjs/common", HTTP_VERBS)

/** The handler of a webhook door: its `@Post` method, or null when it has none. */
const handlerOf = (context: Context, controller: ClassNode): TSESTree.MethodDefinition | null => methodsDecoratedBy(context, controller, "@nestjs/common", "Post")[0] ?? null

/** Aliased decorators retain the HTTP verb exported by Nest, rather than their local spelling. */
const routeVerbs = (context: Context, route: TSESTree.MethodDefinition): (string | undefined)[] => decoratorsFrom(context, route, "@nestjs/common", HTTP_VERBS).map((decorator) => HTTP_VERBS.find((verb) => isImportedFrom(context, decoratorCallee(decorator), "@nestjs/common", verb)))

/** One unambiguous POST plus at most one unambiguous GET; stacked verb decorators grant no extra routes. */
const validRoutes = (context: Context, routes: TSESTree.MethodDefinition[]): boolean => {
    const verbs = routes.flatMap((route) => routeVerbs(context, route))
    return verbs.length === routes.length && verbs.filter((verb) => verb === "Post").length === 1
        && verbs.filter((verb) => verb === "Get").length <= 1 && verbs.every((verb) => verb === "Post" || verb === "Get")
}

/** A route's name is only presentation, never its identity. */
const methodName = (method: TSESTree.MethodDefinition): string => method.key.type === "Identifier" ? method.key.name : "the handler"

/** Decisions are equally forbidden in the delivery and subscription doors. */
const reportDecisions = (context: Context, method: TSESTree.MethodDefinition): void => {
    walk(method.value.body, (child) => {
        if (DECISION_NODES.has(child.type)) context.report({ node: child, messageId: "branch", data: { what: child.type === "LogicalExpression" ? child.operator : child.type.replace(/(Statement|Expression)$/, "").toLowerCase() } })
    })
}

/** A declared combined intake can forward the exact proof result. Static replies must be immutable. */
const reportPostReturns = (context: Context, hfs: HfsView, handler: TSESTree.MethodDefinition): void => {
    const reply = verifiedReply(context, hfs, handler)
    walk(handler.value.body, (child) => {
        if (child !== reply?.echo && child.type === "ReturnStatement" && child.argument && !isProviderAcknowledgement(context, hfs, child.argument)) context.report({ node: child, messageId: "returns", data: { name: methodName(handler) } })
    })
}

/** Delivery calls consist only of the completed proof and one domain inbox intake. */
const deliveryCallKind = (context: Context, hfs: HfsView, entry: MethodCall, separateProof: boolean, proof: TSESTree.CallExpression | null): "call" | "proof" | "intake" => {
    if (entry.receiver === null) return "call"
    if (isSignatureType(context, entry.receiver) && entry.method === "verify") return "proof"
    if (!isDomainServiceType(context, hfs, entry.receiver)) return "call"
    if (separateProof && entry.call === proof) return "proof"
    return "intake"
}

/** A declared proof is no escape hatch for dispatching commands behind the intake door. */
const reportDomainDispatch = (context: Context, hfs: HfsView, call: TSESTree.CallExpression, receiver: TSESTree.Expression | null): void => {
    if (receiver !== null && isDomainServiceType(context, hfs, receiver) && webhookIntakeDispatchesCommand(context, hfs, call)) context.report({ node: call, messageId: "handoff" })
}

/** Delivery calls consist only of the completed proof and one domain inbox intake. */
const reportIntakeCalls = (context: Context, hfs: HfsView, handler: TSESTree.MethodDefinition): void => {
    const proof = firstWebhookVerification(context, hfs, handler)
    const calls = callsOf(handler)
    const domainCalls = calls.filter(({ receiver }) => receiver !== null && isDomainServiceType(context, hfs, receiver))
    const separateProof = domainCalls.length > 1 && domainCalls.some(({ call }) => call === proof)
    let intake = 0
    for (const entry of calls) {
        const { call } = entry
        reportDomainDispatch(context, hfs, call, entry.receiver)
        const kind = deliveryCallKind(context, hfs, entry, separateProof, proof)
        if (kind === "proof") continue
        if (kind === "intake") {
            intake += 1
            continue
        }
        context.report({ node: call, messageId: "call", data: { what: context.sourceCode.getText(call.callee) } })
    }
    if (intake !== 1) context.report({ node: handler.key, messageId: "intakeCalls", data: { name: methodName(handler), count: String(intake) } })
}

/** A challenge calls its domain verifier once and echoes exactly the returned value. */
const reportChallenge = (context: Context, hfs: HfsView, handler: TSESTree.MethodDefinition): void => {
    const challenge = firstWebhookChallenge(context, hfs, handler)
    let echoes = 0
    walk(handler.value.body, (child) => {
        if (child.type !== "ReturnStatement") return
        echoes += 1
        if (!isWebhookChallengeReturn(context, child, challenge)) context.report({ node: child, messageId: "returns", data: { name: methodName(handler) } })
    })
    if (echoes === 0) context.report({ node: handler.key, messageId: "returns", data: { name: methodName(handler) } })
    for (const { call, receiver } of callsOf(handler)) {
        reportDomainDispatch(context, hfs, call, receiver)
        if (call !== challenge?.call) context.report({ node: call, messageId: "call", data: { what: context.sourceCode.getText(call.callee) } })
    }
}

/** Branch and call restrictions apply to both routes. */
const reportRoute = (context: Context, hfs: HfsView, handler: TSESTree.MethodDefinition, challenge = false): void => {
    reportDecisions(context, handler)
    if (challenge) reportChallenge(context, hfs, handler)
    else {
        reportPostReturns(context, hfs, handler)
        reportIntakeCalls(context, hfs, handler)
    }
}

/** The provider file contains one controller; an exported PROVIDER_ACK declaration may accompany it. */
const reportDoor = (context: Context, hfs: HfsView, program: TSESTree.Program): void => {
    const doors = doorsOf(context, program)
    const [door] = doors
    if (doors.length !== 1 || !door) return
    const routes = routeMethods(context, door)
    if (!validRoutes(context, routes)) return
    const handler = handlerOf(context, door)
    if (handler) reportRoute(context, hfs, handler)
    for (const challenge of methodsDecoratedBy(context, door, "@nestjs/common", "Get")) reportRoute(context, hfs, challenge, true)
}

/** Resolve a decorator or method through its imported alias to its declaration. */
const targetSymbol = (checker: ts.TypeChecker, node: ts.Node): ts.Symbol | undefined => resolvedSymbol(checker, checker.getSymbolAtLocation(node))

/** Unwrap const/satisfies annotations without granting a computed declaration a proof. */
function unwrapTs(node: ts.Node): ts.Node
function unwrapTs(node: ts.Node | null | undefined): ts.Node | null | undefined
function unwrapTs(node: ts.Node | null | undefined): ts.Node | null | undefined {
    while (node && (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node))) node = node.expression
    return node
}

/** Static object properties keep aliases, spreads and computed literal keys readable. Last writes win. */
const propertyValue = (checker: ts.TypeChecker, expression: ts.Node | null | undefined, name: string, seen = new Set<ts.Node>()): ts.Node | null => {
    const node = unwrapTs(expression)
    if (!node || seen.has(node)) return null
    seen.add(node)
    if (ts.isObjectLiteralExpression(node)) {
        for (const property of [...node.properties].reverse()) {
            if (ts.isSpreadAssignment(property)) {
                const value = propertyValue(checker, property.expression, name, seen)
                if (value) return value
            } else if (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) {
                const key = ts.isComputedPropertyName(property.name) ? unwrapTs(property.name.expression) : property.name
                if ((ts.isIdentifier(key) || ts.isStringLiteralLike(key)) && key.text === name) return ts.isPropertyAssignment(property) ? property.initializer : property.name
            }
        }
        return null
    }
    const symbol = targetSymbol(checker, ts.isPropertyAccessExpression(node) ? node.name : node)
    for (const declaration of declarationsOf(symbol)) {
        const value = propertyValue(checker, childNode(declaration, "initializer"), name, seen)
        if (value) return value
    }
    return null
}

/** `be-webhook-scope`: the domain intake a webhook door calls only records the delivery. */
export const webhookScope: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "The domain intake a webhook door calls records the inbox delivery and processes nothing inside its receipt transaction." },
        schema: [],
        messages: {
            intake: "[BE_WEBHOOK_SCOPE] The domain intake this webhook door calls processes the delivery inside its receipt transaction: a `process` callback, a call to the command or query bus, or a call to a domain service that is not a receipt port. The receipt transaction only records the inbox delivery (the platform Inbox, or a domain receipt port whose constructor takes only platform ports, one of them the Inbox) and publishes the typed outbox event; a reactor or job processes the delivery after commit.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        if (hfs.slotOf(context.filename) !== SLOT || !baseName(context.filename).endsWith(".webhook.ts")) return {}
        return {
            CallExpression(call) {
                if (call.callee.type === "MemberExpression" && isDomainServiceType(context, hfs, call.callee.object)
                    && webhookIntakeProcessesDelivery(context, hfs, call)) context.report({ node: call, messageId: "intake" })
            },
        }
    },
}

/** A provider webhook door: one signed `@Post`, the signature proof, one domain intake call, nothing else. */
export const webhookShape: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A webhook door has one signed POST that verifies first, hands off once to a domain inbox intake and returns empty or its own literal PROVIDER_ACK, plus an optional signed GET that echoes only its domain verifier result. No command bus reaches the door or intake." },
        schema: [],
        messages: {
            branch: "`{{what}}` is a decision or a loop in a webhook door. The door proves the delivery and hands it over: a refusal is the thrown error of `verify`, and every other decision belongs in the domain intake method.",
            call: "`{{what}}` is a call a webhook door does not make. The handler starts with the shared signature proof or a declared domain verifier and hands the delivery to one domain intake; a declared domain method may do both internally. Parsing, mapping and publishing belong in the domain service.",
            intakeCalls: "`{{name}}` makes {{count}} domain intake calls. A webhook hands the verified delivery to exactly one domain method that records its inbox delivery in a transaction; a separate first domain proof is allowed, and a second intake is orchestration that belongs in that method.",
            returns: "`{{name}}` returns an undeclared or computed body. POST forwards its declared combined verifier result unchanged, returns empty or returns the exported `PROVIDER_ACK` const of this webhook feature, initialized only with literal object/string data and declared `as const` or with a readonly literal type. GET echoes exactly its first declared domain verifier call's result. Other domain data, inline literals and computed bodies are refused.",
            handoff: "A webhook door, its declaring HTTP module or its called domain method reaches the command/query bus or a feature command handler. A delivery or challenge verifier cannot conceal command dispatch. Verify, record the inbox delivery, and let a reactor or job dispatch the command afterward.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const name = baseName(context.filename)
        const isDoor = name.endsWith(".webhook.ts")
        if (hfs.slotOf(context.filename) !== SLOT || !(isDoor || name.endsWith(".module.ts"))) return {}
        return {
            "Program:exit"(program) {
                for (const node of webhookForbiddenReferences(context, hfs, program)) context.report({ node, messageId: "handoff" })
                if (isDoor) reportDoor(context, hfs, program)
            },
        }
    },
}

/** The first statement of the handler is the unconditional signature proof. */
export const webhookVerifyFirst: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "POST starts with an unconditional shared signature or declared domain proof. An optional GET starts with its domain challenge verifier, binding or returning only that result. Async proofs are awaited before any other work." },
        schema: [],
        messages: {
            first: "`{{name}}` does not start with an unconditional webhook proof. POST starts with `WebhookSignatureService.verify` or a declared domain verifier. GET first binds or returns its declared domain verifier's challenge result. Await an async proof. Domain verifier service names end in `Verifier` or `verify`, or their methods appear in the adjacent HTTP module's exported `webhookVerifiers` array. No data call or other work may run before verification, including inside its arguments.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        if (hfs.slotOf(context.filename) !== SLOT || !baseName(context.filename).endsWith(".webhook.ts")) return {}
        return {
            "Program:exit"(program) {
                for (const door of doorsOf(context, program)) {
                    for (const handler of methodsDecoratedBy(context, door, "@nestjs/common", ["Post", "Get"])) {
                        const challenge = decoratorsFrom(context, handler, "@nestjs/common", "Get").length > 0
                        const proven = challenge ? firstWebhookChallenge(context, hfs, handler) : firstWebhookVerification(context, hfs, handler)
                        if (!proven) context.report({ node: handler.key, messageId: "first", data: { name: methodName(handler) } })
                    }
                }
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "webhook-shape": webhookShape,
    "webhook-verify-first": webhookVerifyFirst,
    "webhook-scope": webhookScope,
    "webhook-inbox-key": webhookInboxKey,
} satisfies Rules

/** Every rule of this law at `error`. */
export const recommended: Recommended = {
    "starci-be/webhook-shape": "error",
    "starci-be/webhook-verify-first": "error",
    "starci-be/webhook-scope": "error",
    "starci-be/webhook-inbox-key": "error",
}
