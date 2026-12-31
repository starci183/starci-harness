/**
 * `no-interpolated-log-message`: the first argument of a log call names an event of a `<module>.log-events.ts` file, `logger.info(OrderLogEvent.Paid, { orderId })`,
 * and what varies goes in the fields. The other right way, a sentence written at the call, is not ours: it can be read, not counted or searched.
 *
 * The logger is known by the type this file writes for it, the `Logger` of `platform/logging`. Specs and `platform/logging` itself are left out.
 *
 * WHAT IT LETS THROUGH: a logger no line of this file writes a type for, and an event that arrives in a variable.
 */
import { hfsOf } from "../lib/hfs.ts"
import { decoratorsOf, memberName, typesOf, unwrapped } from "../lib/names.ts"
import { isSpecFile } from "../lib/path.ts"
import { isOwnedBy } from "../lib/ports.ts"
import type { Context, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"

const LEVELS: ReadonlySet<string | null> = new Set(["debug", "info", "warn", "error", "fatal"])

const isLogger = (context: Context, node: Node): boolean =>
    typesOf(context, node).some((type) => type.kind === "import" && type.name === "Logger") || decoratorsOf(context, node).some(({ origin }) => origin?.name === "InjectLogger")

/** Whether a message is made where it is logged: a string, a template, or strings joined. */
const isWritten = (node: Node): boolean => {
    const value = unwrapped(node)
    return value.type === "TemplateLiteral" || value.type === "BinaryExpression" || (value.type === "Literal" && typeof value.value === "string")
}

/** A log line names an event of the module's list. */
export const noInterpolatedLogMessage: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "The first argument of a log call is a named event; what varies goes in the fields." },
        schema: [],
        messages: {
            message: "A sentence cannot be counted or searched. Name the event in `<module>.log-events.ts` and pass what varies as fields: `logger.{{level}}(OrderLogEvent.Paid, { orderId })`.",
        },
    },
    create(context) {
        if (isSpecFile(context.filename) || isOwnedBy(hfsOf(context), context.filename, "platform", "logging")) return {}
        return {
            CallExpression(node) {
                const callee = unwrapped(node.callee)
                const [message] = node.arguments
                if (callee.type !== "MemberExpression" || message === undefined || !isWritten(message)) return
                const level = memberName(callee)
                if (level === null || !LEVELS.has(level) || !isLogger(context, callee.object)) return
                context.report({ node: message, messageId: "message", data: { level } })
            },
        }
    },
}

/** The rules of this file, by name. */
export const rules = { "no-interpolated-log-message": noInterpolatedLogMessage } satisfies Rules
/** On at error. */
export const recommended: Recommended = { "starci-be/no-interpolated-log-message": "error" }
