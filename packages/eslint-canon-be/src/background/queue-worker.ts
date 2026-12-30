/**
 * The rule that keeps the broker from ending a job (catalog `be-worker-stall-limit` `BE_WORKER_STALL_LIMIT`, `contexts/code/be/jobs/start-count.yaml`).
 *
 * The row of a job counts its starts and is parked after the last one. BullMQ keeps a count of its own, `maxStalledCount`: how often a job whose worker stopped is handed out again, over
 * the whole life of the job. Past it BullMQ ends the job in Redis alone, so the row stays `running` and nobody is told. Every worker `platform/queue` starts therefore names
 * `maxStalledCount: MAX_STALLED`, and `MAX_STALLED` of `queue.policy.ts` is `Number.MAX_SAFE_INTEGER`.
 *
 * BullMQ types the option as an optional number: a type can ask for it, but cannot tell a limit from none. Whether a worker that keeps stopping really ends parked is shown by the
 * `fenced-job/stopped-worker-parks-once` spec of the app; this rule reads only how the options are written.
 */
import { walk } from "../lib/ast.ts"
import { hfsOf } from "../lib/hfs.ts"
import { baseName, isOwnedBy } from "../lib/ports.ts"
import { resolveVariable } from "../lib/transactions.ts"
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import type { Context, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"

const OPTION = "maxStalledCount"
const LIMIT = "MAX_STALLED"
const POLICY = "queue.policy"

/** The options are the third argument of `new Worker(name, processor, options)` and of the factory's `worker(name, processor, options)`. */
const OPTIONS_AT = 2

type Definition = TSESLint.Scope.Definition

/** An expression without the TypeScript wrappers around it. */
const bare = (node: Node): Node => {
    if (node.type === "TSAsExpression" || node.type === "TSSatisfiesExpression" || node.type === "TSNonNullExpression") return bare(node.expression)
    return node
}

/** The module an import definition comes from, or undefined for any other definition. */
const importedFrom = (definition: Definition | undefined): string | undefined =>
    definition?.type === "ImportBinding" && definition.parent?.type === "ImportDeclaration" ? definition.parent.source.value : undefined

const importedNameOf = (definition: Definition | undefined): string | undefined => {
    const node = definition?.node
    if (node?.type !== "ImportSpecifier") return undefined
    return node.imported.type === "Identifier" ? node.imported.name : node.imported.value
}

/** True for the class `Worker` of BullMQ, under whatever name the file imports it. */
const isBullmqWorker = (context: Context, callee: Node): boolean => {
    if (callee.type === "Identifier") {
        const definition = resolveVariable(context.sourceCode, callee)?.defs[0]
        return importedFrom(definition) === "bullmq" && importedNameOf(definition) === "Worker"
    }
    if (callee.type !== "MemberExpression" || callee.object.type !== "Identifier" || nameOf(callee.property, callee.computed) !== "Worker") return false
    return importedFrom(resolveVariable(context.sourceCode, callee.object)?.defs[0]) === "bullmq"
}

/** The static name of a property or member key, or undefined. */
const nameOf = (key: Node, computed: boolean): string | undefined => {
    if (key.type === "Literal") return String(key.value)
    return key.type === "Identifier" && !computed ? key.name : undefined
}

/** True for `MAX_STALLED` itself: imported from the queue policy, or declared there. */
const isLimit = (context: Context, value: Node): boolean => {
    const node = bare(value)
    if (node.type !== "Identifier") return false
    const definition = resolveVariable(context.sourceCode, node)?.defs[0]
    const source = importedFrom(definition)
    if (source !== undefined) return source.replace(/\.[cm]?[jt]s$/, "").split("/").pop() === POLICY && importedNameOf(definition) === LIMIT
    return definition?.type === "Variable" && node.name === LIMIT && baseName(context.filename) === `${POLICY}.ts`
}

/** The initializer of the `const` an identifier names, or undefined. */
const constantOf = (definition: Definition | undefined): Node | undefined => {
    if (definition?.type !== "Variable" || definition.parent?.type !== "VariableDeclaration" || definition.parent.kind !== "const") return undefined
    return definition.node.id.type === "Identifier" ? (definition.node.init ?? undefined) : undefined
}

/** True for a parameter of the factory function `worker` itself: it hands its options on, and the calls of `worker` are judged. */
const isHandedOn = (definition: Definition | undefined): boolean => {
    if (definition?.type !== "Parameter") return false
    const holder = definition.node.parent
    if (holder?.type !== "Property" && holder?.type !== "MethodDefinition" && holder?.type !== "PropertyDefinition") return false
    return nameOf(holder.key, holder.computed) === "worker"
}

/** What options say of the limit: `none` is set, they do not name it (`absent`), they set an `other` value, or they cannot be read here (`unseen`). */
type Verdict = "none" | "absent" | "other" | "unseen"

/** Reads the last word an options expression has on the limit; `seen` stops a constant that names itself. */
const verdictOf = (context: Context, expression: Node, seen: ReadonlySet<Node> = new Set()): Verdict => {
    const node = bare(expression)
    if (seen.has(node)) return "unseen"
    if (node.type === "Identifier") {
        const constant = constantOf(resolveVariable(context.sourceCode, node)?.defs[0])
        return constant === undefined ? "unseen" : verdictOf(context, constant, new Set([...seen, node]))
    }
    if (node.type !== "ObjectExpression") return "unseen"
    let verdict: Verdict = "absent"
    for (const property of node.properties) {
        if (property.type === "SpreadElement") {
            const spread = verdictOf(context, property.argument, new Set([...seen, node]))
            // a spread without the option leaves what stood before it; one that cannot be read may overwrite it
            if (spread !== "absent") verdict = spread
            continue
        }
        const name = nameOf(property.key, property.computed)
        if (name === OPTION) verdict = isLimit(context, property.value) ? "none" : "other"
        else if (name === undefined) verdict = "unseen"
    }
    return verdict
}

/** True for `Number.MAX_SAFE_INTEGER`. */
const isUnlimited = (value: Node | null | undefined): boolean => {
    if (!value) return false
    const node = bare(value)
    return node.type === "MemberExpression" && node.object.type === "Identifier" && node.object.name === "Number" && nameOf(node.property, node.computed) === "MAX_SAFE_INTEGER"
}

/** Every worker of `platform/queue` leaves the end of a job to its row. */
export const workerStallLimit: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "Every BullMQ worker of platform/queue names maxStalledCount as MAX_STALLED, and MAX_STALLED is no limit." },
        schema: [],
        messages: {
            noLimitNamed:
                "BullMQ ends this queue's jobs by itself: the worker options do not end with `maxStalledCount: MAX_STALLED`. A job whose worker stopped too often then ends in Redis alone: its row stays `running` and nobody is told. The row counts the starts and parks the job. Write `maxStalledCount: MAX_STALLED` in the options of this call, after every spread, and import `MAX_STALLED` from `./queue.policy`; no number of your own, no other constant (contexts/code/be/jobs/start-count.yaml).",
            limited:
                "`MAX_STALLED` is a limit here, and past it BullMQ ends a job in Redis alone: its row stays `running` and nobody is told. Write `export const MAX_STALLED = Number.MAX_SAFE_INTEGER`; how many starts a job gets is `ATTEMPTS`, counted on its row (contexts/code/be/jobs/start-count.yaml).",
        },
    },
    create(context) {
        const file = context.filename
        if (!isOwnedBy(hfsOf(context), file, "platform", "queue") || /\.spec\.[cm]?ts$/.test(file)) return {}
        const judge = (node: TSESTree.CallExpression | TSESTree.NewExpression, handsOn: boolean): void => {
            const options = node.arguments[OPTIONS_AT]
            if (handsOn && options?.type === "Identifier" && isHandedOn(resolveVariable(context.sourceCode, options)?.defs[0])) return
            if (options === undefined || options.type === "SpreadElement" || verdictOf(context, options) !== "none") context.report({ node: options ?? node, messageId: "noLimitNamed" })
        }
        return {
            Program(program) {
                walk(program, (node) => {
                    if (node.type === "NewExpression" && isBullmqWorker(context, node.callee)) judge(node, true)
                    if (node.type === "CallExpression" && node.callee.type === "MemberExpression" && nameOf(node.callee.property, node.callee.computed) === "worker") judge(node, false)
                    if (baseName(file) !== `${POLICY}.ts` || node.type !== "VariableDeclarator" || node.id.type !== "Identifier" || node.id.name !== LIMIT) return
                    if (!isUnlimited(node.init)) context.report({ node, messageId: "limited" })
                })
            },
        }
    },
}

export const rules = {
    "worker-stall-limit": workerStallLimit,
} satisfies Rules

/** The level this law asks for: `error`, switched off nowhere. */
export const recommended: Recommended = {
    "starci-be/worker-stall-limit": "error",
}
