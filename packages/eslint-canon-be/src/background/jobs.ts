
import ts from "typescript"
import { keyName, walk } from "../lib/ast.ts"
import { isDatabaseReceiver } from "../lib/db-writes.ts"
import { isQueryBuilder } from "../lib/entity-writes.ts"
import { hfsOf, inTestWorld } from "../lib/hfs.ts"
import { isCapabilityFile, isJobFollowType, isOwnedType, JOB_FOLLOW_CALLS, ownerNameOf, packageOfFile } from "../lib/ports.ts"
import { isPackageType, resolvedSymbol, typeOrigins, typed } from "../lib/types.ts"
import type { TSESTree } from "@typescript-eslint/utils"
import type { Context, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"
import type { HfsView } from "../lib/hfs.ts"
import { declarationsOf, sourceFileOf } from "../lib/foreign.ts"

const isJobClaimsType = (context: Context, node: Node): boolean => isOwnedType(context, node, { name: "JobClaims", capability: "jobs", tier: "platform" })
const isClaimedJobType = (context: Context, node: Node): boolean => isOwnedType(context, node, { name: "ClaimedJob", capability: "jobs", tier: "platform" })
const isEffectsType = (context: Context, node: Node): boolean => isOwnedType(context, node, { name: "Effects", capability: "effects", tier: "platform" })
const isRealtimeHubType = (context: Context, node: Node): boolean => isOwnedType(context, node, { name: "RealtimeHub", capability: "realtime", tier: "platform" })

/** The contract's own members and types the rules below read. */
const ONCE = "once"
const ACT = "act"
const CONFIRM = "confirm"
const OUTSIDE_CALL = "outsideCall"
/** The `typeorm` repositories: they read and write beside the manager, data source and query runner. */
const REPOSITORY_CLASSES: ReadonlyArray<string> = ["Repository", "TreeRepository", "MongoRepository"]

/** True for a file of the owner itself, and for the test composition. */
const isOwnerOrTest = (hfs: HfsView, file: string): boolean => {
    const tier = hfs.tierOf(file)
    if (tier === "e2e" || tier === "fixtures" || inTestWorld(hfs, file)) return true
    return tier === "platform" && ownerNameOf(hfs, file) === "jobs"
}

/** The names the guarded-write contract fixes: the target job and the token the writer holds. */
const TARGET = "jobId"
const TOKEN = "expectedFencingToken"
/** The property of a claimed job that holds the token it carries. */
const CARRIED = "fencingToken"

/** A property of a TypeScript type by name, or undefined. */
const propertyOf = (type: ts.Type, name: string): ts.Symbol | undefined => type.getProperty(name)

/** True when the property is a required `number`. */
const isRequiredNumber = (checker: ts.TypeChecker, property: ts.Symbol | undefined, location: ts.Node): boolean => {
    if (!property || (property.flags & ts.SymbolFlags.Optional) !== 0) return false
    const type = checker.getTypeOfSymbolAtLocation(property, location)
    return (type.flags & ts.TypeFlags.Number) !== 0
}

/** Calls on the `JobClaims` port, and what a guarded write is: required token, no cast to get around it, and `JobFencedOut` is not swallowed. */
export const jobFenceRequired: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "Every `JobClaims` method that writes an existing job declares a required `expectedFencingToken: number`, a call never casts around it, and a `catch` around a guarded write rethrows." },
        schema: [],
        messages: {
            optionalToken: "`{{method}}` takes a job (`{{target}}`) but its parameter type does not require `{{token}}: number`. Every write to an existing job is guarded by the fencing token the caller holds: declare it required (non-optional, non-nullable) in the type.",
            cast: "This argument of `{{call}}` uses a cast or a non-null assertion. The token a guarded write carries is the one the claim returned: pass it as typed, never `as`, `!` or `any` around it.",
            swallowed: "This `catch` hides a failed guarded write: a `JobFencedOut` means a newer worker owns the job and this one must stop with no further effect. Do not catch around `JobClaims` writes in a step or processor; the `FencedProcessor` base class owns the failure path. Rethrow if you must catch.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const owner = isOwnerOrTest(hfs, context.filename)
        const { checker, toTs } = typed(context)
        const claimsCall = (node: Node): boolean => node.type === "CallExpression" && node.callee.type === "MemberExpression" && !node.callee.computed && isJobClaimsType(context, node.callee.object)
        return {
            // The declaration side: in the owner, each member of the port that takes a job requires the token.
            TSMethodSignature(node) {
                const holder = node.parent.parent
                const holderId = holder && "id" in holder ? holder.id : undefined
                if (!owner || hfs.tierOf(context.filename) !== "platform" || !isJobClaimsType(context, holderId ?? node.parent)) return
                const first = node.params?.[0]
                if (!first) return
                const tsNode = toTs(first)
                const type = tsNode ? checker.getTypeAtLocation(tsNode) : undefined
                // A parameter that already carries the token (the claimed job itself) is a derivation, not a write.
                if (!type || !propertyOf(type, TARGET) || propertyOf(type, CARRIED)) return
                if (!isRequiredNumber(checker, propertyOf(type, TOKEN), tsNode)) {
                    const methodName = node.key && "name" in node.key ? node.key.name : undefined
                    context.report({ node: first, messageId: "optionalToken", data: { method: methodName ?? "this method", target: TARGET, token: TOKEN } })
                }
            },
            CallExpression(node) {
                if (owner || !claimsCall(node)) return
                for (const argument of node.arguments) {
                    walk(argument, (child) => {
                        if (child.type === "TSAsExpression" || child.type === "TSTypeAssertion" || child.type === "TSNonNullExpression") context.report({ node: child, messageId: "cast", data: { call: context.sourceCode.getText(node.callee) } })
                    })
                }
            },
            TryStatement(node) {
                if (owner || !node.handler) return
                let writes = false
                walk(node.block, (child) => { if (claimsCall(child)) writes = true })
                if (!writes) return
                let rethrows = false
                walk(node.handler.body, (child) => { if (child.type === "ThrowStatement") rethrows = true })
                if (!rethrows) context.report({ node: node.handler, messageId: "swallowed" })
            },
        }
    },
}

/** True for a function node that takes a `ClaimedJob`: the domain method a job's step calls. */
const takesClaimedJob = (context: Context, fn: TSESTree.FunctionDeclaration | TSESTree.FunctionExpression | TSESTree.ArrowFunctionExpression): boolean =>
    fn.params.some((param) => {
        const target = param.type === "TSParameterProperty" ? param.parameter : param
        const bound = target.type === "AssignmentPattern" ? target.left : target
        return isClaimedJobType(context, bound)
    })

/** True when the node sits inside a function (or a closure of one) that takes a `ClaimedJob`. */
const insideJobFunction = (context: Context, node: Node): boolean => {
    for (let current: Node | undefined = node.parent; current; current = current.parent) {
        if ((current.type === "FunctionDeclaration" || current.type === "FunctionExpression" || current.type === "ArrowFunctionExpression") && takesClaimedJob(context, current)) return true
    }
    return false
}

/** True for `Effects.once(...)`: a call of `once` on the `Effects` port of `@starci/jobs`. */
const isEffectsOnce = (context: Context, call: TSESTree.CallExpression): boolean =>
    call.callee.type === "MemberExpression"
    && !call.callee.computed
    && call.callee.property.type === "Identifier"
    && call.callee.property.name === ONCE
    && isEffectsType(context, call.callee.object)

/**
 * True for a call of a function that `platform/effects` itself declares and that is handed the `Effects` port (a helper of the piece,
 * such as one that answers what the act answered): the piece runs the functions passed to it inside its own `Effects.once`.
 */
const isEffectsHelperCall = (context: Context, call: TSESTree.CallExpression): boolean => {
    if (!call.arguments.some((argument) => argument.type !== "SpreadElement" && isEffectsType(context, argument))) return false
    const hfs = hfsOf(context)
    const { checker, toTs } = typed(context)
    const target = toTs(call.callee.type === "MemberExpression" ? call.callee.property : call.callee)
    const symbol = resolvedSymbol(checker, target ? checker.getSymbolAtLocation(target) : undefined)
    return (declarationsOf(symbol)).some((declaration) => {
        const file = String(sourceFileOf(declaration).fileName).replace(/\\/g, "/")
        return isCapabilityFile(hfs, file, "effects")
    })
}

/**
 * True when the expression is handed to the effects piece as an act or a confirm read: the value of `act` or `confirm` in the call
 * object of `Effects.once`, or a function argument of a helper of the piece.
 */
const isHandedToEffects = (context: Context, expression: Node): boolean => {
    const parent = expression.parent
    if (parent?.type === "CallExpression" && parent.arguments.includes(expression as TSESTree.CallExpressionArgument)) return isEffectsHelperCall(context, parent)
    if (parent?.type !== "Property" || parent.value !== expression) return false
    const key = keyName(parent.key)
    if (key !== ACT && key !== CONFIRM) return false
    const object = parent.parent
    const call = object?.parent
    return object?.type === "ObjectExpression" && call?.type === "CallExpression" && call.arguments.includes(object) && isEffectsOnce(context, call)
}

/**
 * True when the function is an act or a confirm read the effects piece runs: handed to it directly, or bound to a `const` whose every
 * use hands it to the piece (`const act = () => ...` then `{ act }`).
 */
const isEffectsAct = (context: Context, fn: Node): boolean => {
    if (isHandedToEffects(context, fn)) return true
    const declarator = fn.parent
    if (declarator?.type !== "VariableDeclarator" || declarator.init !== fn || declarator.id.type !== "Identifier") return false
    if (declarator.parent.type !== "VariableDeclaration" || declarator.parent.kind !== "const") return false
    const uses = context.sourceCode.getDeclaredVariables(declarator).flatMap((variable) => variable.references.filter((reference) => !reference.init))
    // A use that only calls it (`return act()`, a path with no job) makes no outside call of a job by itself; the rule judges the uses that hand it on.
    const handed = uses.filter((reference) => !(reference.identifier.parent.type === "CallExpression" && reference.identifier.parent.callee === reference.identifier))
    return handed.length > 0 && handed.every((reference) => isHandedToEffects(context, reference.identifier))
}

/** True when the call is an act or a confirm read the effects piece runs: inside a function handed to `Effects.once` or to a helper of the piece. */
const insideEffectCall = (context: Context, node: Node): boolean => {
    for (let current: Node | undefined = node.parent; current; current = current.parent) {
        if ((current.type === "FunctionExpression" || current.type === "ArrowFunctionExpression") && isEffectsAct(context, current)) return true
    }
    return false
}

/** The marker a port declares its outside reads with: `OutsideReads<"member" | ...>` of `@starci/jobs`. */
const OUTSIDE_READS = "OutsideReads"

/** True for the phantom property of `OutsideReads`, judged by where it is declared: the interface `platform/effects` declares. */
const isOutsideReadsMarker = (hfs: HfsView, property: ts.Symbol): boolean =>
    (declarationsOf(property)).some((declaration) => {
        const holder = declaration.parent
        if (!ts.isInterfaceDeclaration(holder) || holder.name.text !== OUTSIDE_READS) return false
        const file = String(sourceFileOf(declaration).fileName).replace(/\\/g, "/")
        return isCapabilityFile(hfs, file, "effects")
    })

/**
 * The members a port declares as outside READS: the string literals of the `OutsideReads` its type extends (the port's interface, or an
 * interface merged with a client class) or that the contract a class implements extends. A member the port does not declare is an act, so a forgotten declaration only makes the rule stricter.
 */
const declaredReads = (hfs: HfsView, checker: ts.TypeChecker, type: ts.Type): ReadonlySet<string> => {
    const reads = new Set<string>()
    const collect = (holder: ts.Type): void => {
        for (const property of checker.getPropertiesOfType(holder)) {
            if (!isOutsideReadsMarker(hfs, property)) continue
            const members = checker.getTypeOfSymbol(property)
            for (const part of members.isUnion() ? members.types : [members]) if (part.isStringLiteral()) reads.add(part.value)
        }
    }
    collect(type)
    for (const declaration of declarationsOf(type.getSymbol())) {
        if (!ts.isClassDeclaration(declaration)) continue
        for (const clause of declaration.heritageClauses ?? []) for (const implemented of clause.types) collect(checker.getTypeAtLocation(implemented))
    }
    return reads
}

/** True when the call is a member its port declares as an outside read (`OutsideReads`): a read has no intent to protect. */
const isDeclaredRead = (context: Context, callee: TSESTree.MemberExpression): boolean => {
    if (callee.property.type !== "Identifier") return false
    const { checker, toTs } = typed(context)
    const receiver = toTs(callee.object)
    if (!receiver) return false
    return declaredReads(hfsOf(context), checker, checker.getTypeAtLocation(receiver)).has(callee.property.name)
}

/** True for `outsideCall` of `@starci/jobs`, however the app passes it on: judged by where the called symbol is declared. */
const isOutsideCall = (context: Context, call: TSESTree.CallExpression): boolean => {
    const callee = call.callee.type === "MemberExpression" ? call.callee.property : call.callee
    if (callee.type !== "Identifier" || call.arguments.length !== 1) return false
    const { checker, toTs } = typed(context)
    const target = toTs(callee)
    const symbol = resolvedSymbol(checker, target ? checker.getSymbolAtLocation(target) : undefined)
    return symbol?.name === OUTSIDE_CALL && (declarationsOf(symbol)).some((declaration) => packageOfFile(sourceFileOf(declaration).fileName) === "@starci/jobs")
}

/** True when the call runs on the database: its receiver, or an argument, is a typeorm manager, data source, repository or query builder. */
const touchesDatabase = (context: Context, call: TSESTree.CallExpression): boolean => {
    const onDatabase = (node: Node): boolean =>
        isDatabaseReceiver(context, node) || isQueryBuilder(context, node) || REPOSITORY_CLASSES.some((name) => isPackageType(context, node, name, "typeorm"))
    if (call.arguments.some((argument) => argument.type !== "SpreadElement" && onDatabase(argument))) return true
    return call.callee.type === "MemberExpression" && onDatabase(call.callee.object)
}

/** The first database call inside the request handed to `outsideCall`, or undefined. A function passed by name is not followed. */
const databaseCallIn = (context: Context, request: Node | undefined): TSESTree.CallExpression | undefined => {
    if (request?.type !== "ArrowFunctionExpression" && request?.type !== "FunctionExpression") return undefined
    let found: TSESTree.CallExpression | undefined
    walk(request.body, (child) => {
        if (!found && child.type === "CallExpression" && touchesDatabase(context, child)) found = child
    })
    return found
}

/** An outside call of a job is made by the effects piece: its intent row before the act, its result after. */
export const jobEffectPiece: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "In a job step, and in a function that takes a `ClaimedJob`, every call on an integration port that its port does not declare an outside read (`OutsideReads` of `@starci/jobs`) is the `act` or the `confirm` read of an `Effects.once` call of `@starci/jobs`." },
        schema: [],
        messages: {
            outside: "`{{call}}` is an outside call of a job made without the effects piece. An act outside the database (a provider call, a mail, a paid model call, a write to an index) goes through `Effects.once(key, effect, { act, confirm?, ... })` of `@starci/jobs`: its intent row is committed before the act and its result after, so a crash between them is settled as the effect declares (`repeatable`, `confirm` or `person`) and never acted twice blind. A member that only reads the outside world has no intent to protect: its port declares it in `OutsideReads<\"member\">` of `@starci/jobs` (the port's interface extends it; a client class with no contract merges an interface of its own name that extends it); an undeclared member is an act.",
            database: "`{{call}}` runs on the app's database inside `outsideCall`, which reads a failure of what stands in it as an answer of the other side: a database that refuses the connection would read as a request never sent, and an act that was made would be made again. Only the one request stands inside: read before it (`beforeActing(() => ...)`), write once `Effects.once` has answered. An operation of the app that makes the request in one of its layers and has database work of its own that cannot leave the request goes inside `outsideWork(() => ...)` of `@starci/jobs` instead: what its error shows is never read.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const file = context.filename
        const inStep = hfs.slotOf(file) === "be.feature.jobs.steps"
        const inJob = inStep || hfs.tierOf(file) === "domain"
        const inTest = inTestWorld(hfs, file)
        return {
            CallExpression(node) {
                if (!inTest && isOutsideCall(context, node)) {
                    const call = databaseCallIn(context, node.arguments[0])
                    if (call) context.report({ node: call, messageId: "database", data: { call: context.sourceCode.getText(call.callee) } })
                    return
                }
                const callee = node.callee
                if (!inJob || callee.type !== "MemberExpression" || callee.computed) return
                if (!inStep && !insideJobFunction(context, node)) return
                const origins = typeOrigins(context, callee.object)
                if (!origins.some((origin) => origin.module === null && hfs.tierOf(origin.file) === "integrations")) return
                if (isDeclaredRead(context, callee) || insideEffectCall(context, node)) return
                context.report({ node, messageId: "outside", data: { call: context.sourceCode.getText(callee) } })
            },
        }
    },
}

/** The one door of the app for job progress, from the side root. */
const PROGRESS_DOOR = "src/features/realtime/job-progress/transport/sse/job-progress.controller.ts"

/** A job's progress is a view the frame publishes: no job and no domain method publishes it itself. HFS (`job-progress-door`) judges the declaration and the door. */
export const jobProgressShape: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A function that takes a `ClaimedJob` never calls the `RealtimeHub`, nor does any file of `features/jobs`; the job-progress door calls the follow service and nothing else." },
        schema: [],
        messages: {
            doorCalls: "`{{call}}`: the job-progress door calls the follow service of `@starci/jobs` and nothing else. The service checks access, reads the rows and streams them; move other work out of the door.",
            jobHub: "`{{call}}` publishes to the realtime hub from a job. A job never tells a client itself: declare `progress: { topic }` on the job and report step progress through `JobProgress.report(job, done, total, labelKey)`; the app's one job-progress door follows it.",
            hub: "`{{call}}` publishes to the realtime hub from a function that takes a `ClaimedJob`. The progress of a job is a view the jobs frame publishes after commit: report step progress through `JobProgress.report(job, done, total, labelKey)`, which stores it on the job row first.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const file = context.filename
        const inDomain = hfs.tierOf(file) === "domain"
        const inJobs = (hfs.slotOf(file) ?? "").startsWith("be.feature.jobs")
        const isDoor = file.replaceAll("\\", "/").endsWith(`/${PROGRESS_DOOR}`)
        return {
            CallExpression(node) {
                const callee = node.callee
                if (callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier") return
                // The door calls its follow service and nothing else it holds.
                const follows = JOB_FOLLOW_CALLS.has(callee.property.name) && isJobFollowType(context, callee.object)
                if (!follows && isDoor && callee.object.type === "MemberExpression" && callee.object.object.type === "ThisExpression") context.report({ node, messageId: "doorCalls", data: { call: context.sourceCode.getText(callee) } })
                if (!(inDomain || inJobs) || !isRealtimeHubType(context, callee.object) || (inDomain && !insideJobFunction(context, node))) return
                context.report({ node, messageId: inJobs ? "jobHub" : "hub", data: { call: context.sourceCode.getText(callee) } })
            },
        }
    },
}

export const rules = {
    "job-fence-required": jobFenceRequired,
    "job-effect-piece": jobEffectPiece,
    "job-progress-shape": jobProgressShape,
} satisfies Rules

/** The level these laws ask for: `error`, switched off nowhere. */
export const recommended: Recommended = {
    "starci-be/job-fence-required": "error",
    "starci-be/job-effect-piece": "error",
    "starci-be/job-progress-shape": "error",
}
