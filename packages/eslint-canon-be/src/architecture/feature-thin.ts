/**
 * The rules that hold the thin-feature law (`be-feature-thin` `BE_FEATURE_THIN`) and close the support-role escape
 * (`feature-logic-role` `HFS_FEATURE_LOGIC_ROLE`).
 *
 * A file of the feature tier whose role is one of `ruleParams.be.thinRoles` of the slot manifest
 * (`<name>.handler.ts`, `<name>.resolver.ts`, `<name>.consumer.ts`, `<name>.processor.ts`, `<name>.step.ts`,
 * `<name>.webhook.ts`, `<name>.mapper.ts`, ...) is a door: it maps its parameters and makes ONE delegating
 * call into the modules (a service, the command or query bus, the event bus, a queue producer). No branch,
 * loop, `try` or `throw` on business data and no computation lives in it - the logic belongs to the modules,
 * where every file is unit-covered at 100, and orchestration (step order, compensation, claim, fencing,
 * retry) belongs to the platform. A `mapper` file holds only property mapping: `*.mapper.ts` calls, `new`, and the shape conversions `map` and `toISOString`
 * expressions, no delegating call at all.
 *
 * Kind comes from the SLOT and the TIER (`hfs.tierOf(filename)`, `hfs.ruleParams.thinRoles`), the role from
 * the file-name suffix the closed role vocabulary defines - never a path regex. What a receiver is comes
 * from its TYPE (`Logger` of `platform/logging`, `WebhookSignatureService` of `platform/http-security`) and
 * from whether the member is injected (`injectedMembers`); what a free function is comes from the file its
 * import resolves to. A job `step` records its fence through `JobClaims` (`advance`), and a webhook proves its signature through the shared `verify`
 * or a declared domain verifier as its first call: a separate gate call is free beside the one intake delegation.
 * A combined domain proof and intake counts as the delegation. `.spec.ts` and `.d.ts` are never judged, and neither is a file whose tier is not
 * `feature` or whose role is not a thin role. A clean thin file is never flagged: that is the bar.
 */
import { keyName, walk } from "../lib/ast.ts"
import { cqrsProcess } from "./cqrs.ts"
import { transportHandlers } from "../api/transport.ts"
import { aliasTarget, callsOf, DECISION_NODES, decoratorsFrom, injectedMembers, isMapperCall } from "../lib/doors.ts"
import { hfsOf } from "../lib/hfs.ts"
import { importOf, isImportedFrom } from "../lib/import-source.ts"
import { baseName, isLoggerType, isOwnedType } from "../lib/ports.ts"
import { firstWebhookVerification, isWebhookDomainServiceType } from "../lib/webhook-verifiers.ts"
import { isWebhookForbiddenReceiver } from "../lib/webhook-handoff.ts"
import { isProviderAcknowledgement } from "../lib/webhook-ack.ts"
import type { TSESTree } from "@typescript-eslint/utils"
import type { ClassNode } from "../lib/doors.ts"
import type { Context, Node, Recommended, RuleListener, RuleModule, Rules } from "../lib/rule.ts"
import type { HfsView } from "../lib/hfs.ts"
import { declarationsOf, sourceFileOf } from "../lib/foreign.ts"

/** A node of one of the `DECISION_NODES` types: the visitors built over that set receive only these. */
type BranchNode = TSESTree.IfStatement | TSESTree.SwitchStatement | TSESTree.ConditionalExpression | TSESTree.ForStatement | TSESTree.ForInStatement
    | TSESTree.ForOfStatement | TSESTree.WhileStatement | TSESTree.DoWhileStatement | TSESTree.TryStatement | TSESTree.ThrowStatement | TSESTree.LogicalExpression

/** A node of one of the `COMPUTE_NODES` types: the visitors built over that set receive only these. */
type ComputeNode = TSESTree.BinaryExpression | TSESTree.UnaryExpression | TSESTree.UpdateExpression | TSESTree.AssignmentExpression

/** A node of one of the `FUNCTION_NODES` types. */
type FunctionRoot = TSESTree.FunctionDeclaration | TSESTree.FunctionExpression | TSESTree.ArrowFunctionExpression | TSESTree.MethodDefinition

/** A direct, non-computed member callee. */
type Member = TSESTree.MemberExpressionNonComputedName

/** The expressions that compute a value (a `TemplateLiteral` with an expression joins them). */
const COMPUTE_NODES = new Set(["BinaryExpression", "UnaryExpression", "UpdateExpression", "AssignmentExpression"])

/** The nodes a function can be: the walk for calls and the nesting test use the same set. */
const FUNCTION_NODES = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression", "MethodDefinition"])

/** Whether a node is one of the `FUNCTION_NODES` types. */
const isFunctionRoot = (node: Node): node is FunctionRoot => FUNCTION_NODES.has(node.type)

/** What one decision or loop node is called in a message. */
const BRANCH_WHAT: Readonly<Record<string, string>> = {
    IfStatement: "an `if`",
    SwitchStatement: "a `switch`",
    ConditionalExpression: "a ternary",
    ForStatement: "a `for`",
    ForInStatement: "a `for-in`",
    ForOfStatement: "a `for-of`",
    WhileStatement: "a `while`",
    DoWhileStatement: "a `do-while`",
    TryStatement: "a `try`",
    ThrowStatement: "a `throw`",
}

/** The wraps a call may sit under while still being the call of its statement. */
const STATEMENT_WRAPPERS = new Set(["AwaitExpression", "TSAsExpression", "TSSatisfiesExpression", "TSNonNullExpression", "ChainExpression"])

/** The closed-vocabulary role a file name carries (`<name>.<role>.ts` gives `<role>`), or null. */
const roleOf = (filename: string): string | null => /\.([a-z][a-z0-9-]*)\.ts$/.exec(baseName(filename))?.[1] ?? null

/** The `WebhookSignatureService` of `platform/http-security` - the `verify` a webhook door may call. */
const isSignatureReceiver = (context: Context, node: Node): boolean => isOwnedType(context, node, { name: "WebhookSignatureService", capability: "http-security", tier: "platform" })

/** The shape conversions a mapper may make on a value it received: a collection mapped item by item and a date written as text. They decide nothing and compute nothing. */
const MAPPER_SHAPE_METHODS = new Set(["map", "toISOString"])

/** The `JobClaims` port of `platform/jobs` - the fence a job step records itself through (`advance`): bookkeeping the fenced-job pattern requires, free beside the step's one delegating call. */
const isClaimsReceiver = (context: Context, node: Node): boolean => isOwnedType(context, node, { name: "JobClaims", capability: "jobs", tier: "platform" })

/** The `Logger` port of `platform/logging` - the one call that is always free. */
const isLoggerReceiver = isLoggerType

/** A direct, non-computed member call; other callee shapes keep their ordinary call classification. */
const memberOf = (callee: TSESTree.Expression): Member | null => callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier" ? callee : null

/** Nest-commander's group help is transport bookkeeping in a CLI door. */
const isCliHelp = (role: string, member: Member | null): boolean => role === "cli" && member?.property.name === "help" && member.object.type === "MemberExpression"
    && member.object.object.type === "ThisExpression" && member.object.property.type === "Identifier" && member.object.property.name === "command"

/** A signed number inside the validated immutable provider literal is data, rather than door computation. */
const isLiteralAcknowledgementInitializer = (context: Context, hfs: HfsView, node: Node): boolean => {
    let child: Node = node
    for (let parent: Node | undefined = node.parent; parent; parent = parent.parent) {
        if (parent.type === "VariableDeclarator") return parent.init === child && isProviderAcknowledgement(context, hfs, parent.id)
        child = parent
    }
    return false
}

/** A signed numeric literal in a TypeScript type annotation executes no expression. */
const isSignedNumericLiteralType = (node: Node): boolean => node.type === "UnaryExpression" && node.parent?.type === "TSLiteralType"
    && ["+", "-"].includes(node.operator) && node.argument.type === "Literal" && typeof node.argument.value === "number"

/** The name of a thin file's law is `feature-thin` (`be-feature-thin`). */
export const featureThin: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A feature-tier file of a thin role maps its parameters and makes one delegating call into the modules: no branch, loop, `try`, `throw` or computation, and no call other than the one delegate, a modules function in mapping position, a `*.mapper.ts` function or the Logger." },
        schema: [],
        messages: {
            branch: "{{what}} is a decision or a repetition in a thin file. A feature `<name>.{{role}}.ts` maps its parameters and makes one delegating call into the modules; a branch, a loop, a `try` or a `throw` is business logic that belongs in a service of the modules (where a unit spec covers it) - and orchestration (step order, compensation, claim, fencing, retry) belongs to the platform.",
            compute: "{{what}} computes a value in a thin file. A feature `<name>.{{role}}.ts` maps its parameters and hands them over; an expression that computes is logic that belongs in the modules. Map the value there and read it back.",
            call: "`{{what}}` is a call a thin file does not make. It calls exactly one injected member (a service, a bus `execute`, an event bus, a queue producer) or one function of the modules, and pure `*.mapper.ts` functions and the `Logger` port are free{{webhook}}; a webhook hands off through domain intake and the inbox/outbox, never a command/query bus or a feature handler. Everything else - parsing, mapping by hand, a helper, a second dependency - is logic that belongs in the modules.",
            many: "`{{name}}` makes a second delegating call here. A thin file makes exactly one; a second is orchestration - step order, compensation, claim, fencing, retry - and belongs to a capability of the platform or inside the service the file calls.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const name = baseName(context.filename)
        if (name.endsWith(".spec.ts") || name.endsWith(".d.ts")) return {}
        const role = roleOf(name)
        if (role === null || !(hfs.ruleParams.thinRoles ?? []).includes(role)) return {}
        if (hfs.tierOf(context.filename) !== "feature") return {}
        const sourceCode = context.sourceCode
        const mapperFile = role === "mapper"
        const webhookDoor = role === "webhook" && hfs.slotOf(context.filename) === "be.feature.webhooks.http"

        /** The injected member names of a class: constructor parameter properties and properties carrying an injector decorator. */
        const memberNames = new Map<ClassNode, Set<string>>()
        const injectedNamesOf = (classNode: ClassNode): Set<string> => {
            const known = memberNames.get(classNode)
            if (known) return known
            const names = new Set<string>()
            for (const { node } of injectedMembers(context, classNode)) {
                if (node.type === "TSParameterProperty" && node.parameter.type === "Identifier") names.add(node.parameter.name)
                else if (node.type === "PropertyDefinition") {
                    const key = keyName(node.key)
                    if (key !== null) names.add(key)
                }
            }
            memberNames.set(classNode, names)
            return names
        }

        /**
         * The class `this` binds at a node's position: the nearest enclosing class, or null when a non-arrow
         * function or an object-literal method rebinds `this` in between (a method's own `FunctionExpression`
         * value is skipped - a method's `this` is the class).
         */
        const thisClassOf = (node: Node): ClassNode | null => {
            for (let parent: Node | undefined = node.parent; parent; parent = parent.parent) {
                if (parent.type === "ClassDeclaration" || parent.type === "ClassExpression") return parent
                if (parent.type === "FunctionDeclaration") return null
                if (parent.type === "FunctionExpression" && parent.parent?.type !== "MethodDefinition") return null
            }
            return null
        }

        /** The member name of `this.<member>` the call's receiver names, when it is an injected member of the enclosing class. */
        const injectedMemberOf = (object: TSESTree.Expression, call: Node): string | null => {
            if (object.type !== "MemberExpression" || object.computed || object.object.type !== "ThisExpression" || object.property.type !== "Identifier") return null
            const classNode = thisClassOf(call)
            if (classNode === null) return null
            const member = object.property.name
            return injectedNamesOf(classNode).has(member) ? member : null
        }

        /** True for a call `f(...)` where `f` is imported and its declaration lives outside the feature tier (a function of the modules). */
        const isModulesCall = (callee: Node): boolean => {
            if (callee.type !== "Identifier" || importOf(context, callee) === null) return false
            const symbol = aliasTarget(context, callee)
            return (declarationsOf(symbol)).some((declaration) => hfs.tierOf(sourceFileOf(declaration).fileName) !== "feature")
        }

        /** True when the call IS the statement it sits in: `f(...)`, `await f(...)`, `return (await) f(...)`, or the whole body of a concise arrow. */
        const isStatementCall = (call: Node): boolean => {
            let current: Node = call
            while (current.parent && STATEMENT_WRAPPERS.has(current.parent.type)) current = current.parent
            const parent = current.parent
            return parent?.type === "ExpressionStatement" || parent?.type === "ReturnStatement" || (parent?.type === "ArrowFunctionExpression" && parent.body === current)
        }

        /**
         * What one call is to a thin file: `delegating` (the one call into the modules a file may make),
         * `free` (a mapper, a logger method, a webhook `verify`, a job step's `JobClaims` fence call, a modules function in a mapping position)
         * or `call` (a call a thin file does not make). A `mapper` file holds only mapper calls and `new`.
         */
        const classifyMapperOrCli = (member: Member | null, call: Node): "free" | "call" | null => {
            if (mapperFile && member !== null && MAPPER_SHAPE_METHODS.has(member.property.name) && injectedMemberOf(member.object, call) === null) return "free"
            if (isCliHelp(role, member)) return "free"
            return mapperFile ? "call" : null
        }

        /** The free bookkeeping calls beside an injected member's one delegate. */
        const classifyInjected = (member: Member): "free" | "call" | "delegating" => {
            if (webhookDoor && isWebhookForbiddenReceiver(context, hfs, member.object)) return "call"
            if (isLoggerReceiver(context, member.object)) return "free"
            if (role === "webhook" && member.property.name === "verify" && isSignatureReceiver(context, member.object)) return "free"
            if (role === "step" && isClaimsReceiver(context, member.object)) return "free"
            return "delegating"
        }

        const classify = (call: TSESTree.CallExpression): "free" | "call" | "delegating" => {
            const callee = call.callee
            if (isMapperCall(context, callee)) return "free"
            const member = memberOf(callee)
            const special = classifyMapperOrCli(member, call)
            if (special !== null) return special
            if (member !== null && injectedMemberOf(member.object, call) !== null) return classifyInjected(member)
            if (callee.type === "Identifier" && isModulesCall(callee)) return isStatementCall(call) ? "delegating" : "free"
            return "call"
        }

        /** Every root function of the file (a method body, function or arrow not nested in another function and not inside a decorator subtree). */
        const rootFunctionsOf = (program: TSESTree.Program): FunctionRoot[] => {
            const roots: FunctionRoot[] = []
            walk(program, (node) => {
                if (!isFunctionRoot(node)) return
                for (let parent: Node | undefined = node.parent; parent; parent = parent.parent) {
                    if (parent.type === "Decorator" || FUNCTION_NODES.has(parent.type)) return
                }
                if (node.type === "MethodDefinition" && node.kind === "constructor") return
                roots.push(node)
            })
            return roots
        }

        /** The name a `many` message reports for a function root. */
        const nameOf = (fn: FunctionRoot): string | null => {
            if (fn.type === "MethodDefinition") return keyName(fn.key) ?? "the method"
            if (fn.type === "FunctionDeclaration" && fn.id?.type === "Identifier") return fn.id.name
            const parent = fn.parent
            if (parent?.type === "VariableDeclarator" && parent.id.type === "Identifier") return parent.id.name
            if ((parent?.type === "PropertyDefinition" || parent?.type === "Property") && keyName(parent.key)) return keyName(parent.key)
            return "the function"
        }

        // The two specialized laws own calls and branches inside their methods. Computation remains a file-wide check.
        const specialized = new Set<Node>()
        const slot = hfs.slotOf(context.filename)
        const markMethods = (node: ClassNode): void => {
            const process = cqrsProcess(context, node, slot)
            if (process?.value.body) specialized.add(process.value.body)
            if (node.type === "ClassDeclaration" && role !== "webhook") {
                for (const method of transportHandlers(context, node, slot)) {
                    if (method.value.body) specialized.add(method.value.body)
                }
            }
        }
        const visitors: RuleListener = { ClassDeclaration: markMethods, ClassExpression: markMethods }
        for (const type of DECISION_NODES) {
            visitors[type] = (node: BranchNode) => {
                if (sourceCode.getAncestors(node).some((ancestor) => specialized.has(ancestor))) return
                context.report({ node, messageId: "branch", data: { what: node.type === "LogicalExpression" ? `a \`${node.operator}\`` : BRANCH_WHAT[type], role } })
            }
        }
        for (const type of COMPUTE_NODES) {
            visitors[type] = (node: ComputeNode) => {
                if (isSignedNumericLiteralType(node)) return
                if (webhookDoor && isLiteralAcknowledgementInitializer(context, hfs, node)) return
                context.report({ node, messageId: "compute", data: { what: `an \`${node.operator}\``, role } })
            }
        }
        visitors.TemplateLiteral = (node) => {
            if (node.expressions.length > 0) context.report({ node, messageId: "compute", data: { what: "a template literal with an expression", role } })
        }
        visitors["Program:exit"] = (program) => {
            for (const root of rootFunctionsOf(program)) {
                const body = root.type === "MethodDefinition" ? root.value?.body : root.body
                if (!body || specialized.has(body)) continue
                const proof = role === "webhook" && hfs.slotOf(context.filename) === "be.feature.webhooks.http" && root.type === "MethodDefinition" && decoratorsFrom(context, root, "@nestjs/common", "Post").length > 0
                    ? firstWebhookVerification(context, hfs, root) : null
                const separateDomainProof = proof !== null && root.type === "MethodDefinition" && callsOf(root).filter(({ receiver }) => receiver !== null && isWebhookDomainServiceType(context, hfs, receiver)).length > 1
                let delegating = 0
                walk(body, (node) => {
                    if (node.type !== "CallExpression") return
                    const classified = classify(node)
                    const kind = separateDomainProof && node === proof && classified === "delegating" ? "free" : classified
                    if (kind === "call") context.report({ node, messageId: "call", data: { what: sourceCode.getText(node.callee), webhook: role === "webhook" ? ", plus `verify` of the signature service" : "" } })
                    else if (kind === "delegating") {
                        delegating += 1
                        if (delegating === 2) context.report({ node, messageId: "many", data: { name: nameOf(root) } })
                    }
                })
            }
        }
        return visitors
    },
}

/** A declaration's signed numeric literal is still data, including an enum member or a constant. */
const isSignedNumericLiteral = (node: Node): boolean => node.type === "UnaryExpression" && ["+", "-"].includes(node.operator)
    && node.argument.type === "Literal" && typeof node.argument.value === "number"

/** A DTO's decorator application declares metadata; calls inside its arguments remain ordinary executable calls. */
const isDecoratorApplication = (node: TSESTree.CallExpression): boolean => node.parent?.type === "Decorator" && node.parent.expression === node

/** A Nest command/query constructor initializes its data base through the required, argument-free super call. */
const isCqrsDataConstructor = (context: Context, node: TSESTree.CallExpression): boolean => {
    if (node.callee.type !== "Super" || node.arguments.length !== 0) return false
    for (let parent: Node | undefined = node.parent; parent; parent = parent.parent) {
        if (parent.type === "MethodDefinition") {
            const declaration = parent.parent?.parent
            const superClass = declaration?.type === "ClassDeclaration" || declaration?.type === "ClassExpression" ? declaration.superClass : undefined
            return parent.kind === "constructor" && isImportedFrom(context, superClass, "@nestjs/cqrs", ["Command", "Query"])
        }
        if (["FunctionDeclaration", "ArrowFunctionExpression"].includes(parent.type)) return false
    }
    return false
}

/**
 * `registerEnumType(...)` of `@nestjs/graphql` at module top level of a `<name>.type.ts` file of the GraphQL transport slot
 * (`be.transport.graphql`). It declares a schema enum: `starci app emit` loads only the resolver, scalar and `include` module files, so the
 * registration must sit in a file the resolver imports, and the `.type.ts` is that file (docs/microservices.md#feature-logic-role).
 * The same call in any other role or slot, or nested in a function, stays executable logic.
 */
const isEnumRegistration = (context: Context, hfs: HfsView, node: TSESTree.CallExpression, role: string): boolean => role === "type"
    && hfs.slotOf(context.filename) === "be.transport.graphql"
    && node.parent?.type === "ExpressionStatement" && node.parent.parent?.type === "Program"
    && isImportedFrom(context, node.callee, "@nestjs/graphql", ["registerEnumType"])

/** Non-door feature roles declare data; renaming a policy or a guard must never hide business logic from `be-feature-thin`. */
export const featureLogicRole: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "Non-door roles in the feature tier may declare data, types and DTO metadata, but cannot hold decisions, computation or executable calls." },
        schema: [],
        messages: {
            logic: "[HFS_FEATURE_LOGIC_ROLE] {{what}} puts executable logic in a feature `<name>.{{role}}.ts` support or data file. Keep its declarations and data here; put business logic in the tested modules and delegate through a declared thin feature role.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const name = baseName(context.filename)
        if (name.endsWith(".spec.ts") || name.endsWith(".d.ts")) return {}
        const role = roleOf(name)
        if (role === null || (hfs.ruleParams.thinRoles ?? []).includes(role)) return {}
        if (hfs.tierOf(context.filename) !== "feature") return {}
        // The feature's Nest composition is governed by the module laws. A module suffix in support/ is still support.
        if (["module", "module-definition"].includes(role) && hfs.slotOf(context.filename) !== "be.feature.application.support") return {}

        const report = (node: Node, what: string | undefined): void => context.report({ node, messageId: "logic", data: { what, role } })
        const visitors: RuleListener = {}
        for (const type of DECISION_NODES) {
            visitors[type] = (node: BranchNode) => report(node, node.type === "LogicalExpression" ? `a \`${node.operator}\`` : BRANCH_WHAT[type])
        }
        for (const type of COMPUTE_NODES) {
            visitors[type] = (node: ComputeNode) => {
                if (!isSignedNumericLiteral(node)) report(node, `an \`${node.operator}\``)
            }
        }
        visitors.TemplateLiteral = (node) => {
            if (node.expressions.length > 0) report(node, "a template literal with an expression")
        }
        visitors.CallExpression = (node) => {
            if (!isDecoratorApplication(node) && !isCqrsDataConstructor(context, node) && !isEnumRegistration(context, hfs, node, role)) report(node, `the call \`${context.sourceCode.getText(node.callee)}\``)
        }
        visitors.TaggedTemplateExpression = (node) => report(node, `the tagged call \`${context.sourceCode.getText(node.tag)}\``)
        visitors.NewExpression = (node) => report(node, `the construction \`${context.sourceCode.getText(node.callee)}\``)
        return visitors
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "feature-thin": featureThin,
    "feature-logic-role": featureLogicRole,
} satisfies Rules

/** Every rule of this law at `error`. */
export const recommended: Recommended = {
    "starci-be/feature-thin": "error",
    "starci-be/feature-logic-role": "error",
}
