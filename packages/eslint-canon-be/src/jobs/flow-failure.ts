/**
 * `job-failure-reaches-runner`: what fails inside a job is thrown on to the runner of `@starci/jobs`, which tries again and, when the tries are spent, sets the
 * job aside for a person. The other right way, a `catch` that answers the failure on the spot, is not ours: the job ends as done and nobody learns of it.
 *
 * A job is the code of a `*.processor.ts`, `*.step.ts`, `*.saga-step.ts`, `*.compensation.ts` or `*.consumer.ts`, and any function that is handed a
 * `ClaimedJob`. A `catch` that throws on one road (`if (cause instanceof OrderError) return; throw cause`) chose which failure it answers, and passes;
 * so does one that returns the failure it caught (`return { ok: false, error: cause.code }`), for its caller is told.
 *
 * WHAT IT LETS THROUGH: a function the job calls without handing it the `ClaimedJob`, and a handler of `.catch(...)` that is written elsewhere.
 */
import { memberName, typeNames, unwrapped } from "../lib/names.ts"
import { isSpecFile, normalizePath } from "../lib/path.ts"
import type { TSESTree } from "@typescript-eslint/utils"
import { isNode } from "../lib/rule.ts"
import type { Context, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"

const JOB_FILE = /\.(?:processor|step|saga-step|compensation|consumer)\.ts$/

type FunctionNode = TSESTree.ArrowFunctionExpression | TSESTree.FunctionExpression | TSESTree.FunctionDeclaration

const isFunction = (node: Node): node is FunctionNode =>
    node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression" || node.type === "FunctionDeclaration"

/** Whether a function is handed the job it works for. */
const takesJob = (context: Context, node: FunctionNode): boolean => node.params.some((parameter) => {
    const named = parameter.type === "AssignmentPattern" ? parameter.left : parameter
    return "typeAnnotation" in named && typeNames(context, named.typeAnnotation?.typeAnnotation).some((type) => type.name === "ClaimedJob")
})

/** Whether the code of a job stands here. */
const isInJob = (context: Context, node: Node): boolean => {
    for (let at: Node | null | undefined = node; at; at = at.parent) if (isFunction(at) && takesJob(context, at)) return true
    return false
}

/** Whether a block throws on one of its roads or parks the job; a function inside it runs at another time. */
const handsOn = (context: Context, node: Node): boolean => {
    if (node.type === "ThrowStatement") return true
    if (node.type === "CallExpression" && memberName(unwrapped(node.callee)) === "park") return true
    return (context.sourceCode.visitorKeys[node.type] ?? [])
        .flatMap((key): unknown[] => [Reflect.get(node, key)].flat())
        .some((child) => isNode(child) && !isFunction(child) && handsOn(context, child))
}

/** Whether a handler returns the failure it was handed, so that its caller is told. */
const isTold = (context: Context, handler: TSESTree.CatchClause | FunctionNode): boolean =>
    context.sourceCode.getDeclaredVariables(handler).flatMap((variable) => variable.references).some(({ identifier }) => {
        for (let at: Node | null | undefined = identifier; at && at !== handler; at = at.parent) {
            if (at.type === "ReturnStatement" || (at === handler.body && at.type !== "BlockStatement")) return true
        }
        return false
    })

/** A failure inside a job reaches the runner. */
export const jobFailureReachesRunner: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A catch inside a job throws on, so that the runner tries again and sets the job aside for a person." },
        schema: [],
        messages: {
            swallowed: "This catch ends the job as done although something failed. Let it throw: the runner tries again and sets the job aside for a person. To answer one known failure, name it and throw the rest: `if (cause instanceof OrderError) return; throw cause`.",
        },
    },
    create(context) {
        if (isSpecFile(context.filename)) return {}
        const isJobFile = JOB_FILE.test(normalizePath(context.filename))
        const judge = (node: Node, handler: TSESTree.CatchClause | FunctionNode): void => {
            if ((isJobFile || isInJob(context, node)) && !handsOn(context, handler.body) && !isTold(context, handler)) context.report({ node, messageId: "swallowed" })
        }
        return {
            CatchClause(node) {
                judge(node, node)
            },
            CallExpression(node) {
                const [handler] = node.arguments
                if (memberName(unwrapped(node.callee)) === "catch" && handler !== undefined && isFunction(handler)) judge(node, handler)
            },
        }
    },
}

/** The rules of this file, by name. */
export const rules = { "job-failure-reaches-runner": jobFailureReachesRunner } satisfies Rules
/** On at error. */
export const recommended: Recommended = { "starci-be/job-failure-reaches-runner": "error" }
