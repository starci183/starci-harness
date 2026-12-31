/**
 * `throw-domain-error`: product code throws the error class of its module, `throw new OrderError({ code: OrderErrorCode.Closed })`, and the door turns the
 * code into a status and words. The other right ways, a bare `Error` with a sentence and an exception of the framework that names its own status, are
 * not ours: a caller cannot tell a bare error apart, and a status in a service ties it to one door.
 *
 * Domain, integration and feature code is judged. `platform/` is not, for there the framework's errors are translated; nor are specs.
 *
 * WHAT IT LETS THROUGH: `throw makeError()`, a caught error thrown on, and a rejected promise.
 */
import { hfsOf } from "../lib/hfs.ts"
import { originOf, unwrapped } from "../lib/names.ts"
import { isSpecFile } from "../lib/path.ts"
import type { Recommended, RuleModule, Rules } from "../lib/rule.ts"

const JUDGED_TIERS: ReadonlySet<string | null> = new Set(["domain", "integrations", "feature"])

/** The packages whose errors name a transport. */
const TRANSPORT_PACKAGES = /^(?:@nestjs\/|graphql$)/

/** Product code throws the error of its module. */
export const throwDomainError: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "Product code throws its module's error class with a code, not a bare Error and not an exception of the framework." },
        schema: [],
        messages: {
            thrown: "`{{name}}` carries no code a caller can act on. Throw the module's own error: `throw new OrderError({ code: OrderErrorCode.Closed })`, from `errors/<module>.error.ts`.",
        },
    },
    create(context) {
        if (isSpecFile(context.filename) || !JUDGED_TIERS.has(hfsOf(context).tierOf(context.filename) ?? null)) return {}
        return {
            ThrowStatement(node) {
                const thrown = unwrapped(node.argument)
                if (thrown.type !== "NewExpression") return
                const origin = originOf(context, thrown.callee)
                const refused = origin?.kind === "global" || (origin?.kind === "import" && TRANSPORT_PACKAGES.test(origin.from ?? ""))
                if (refused) context.report({ node, messageId: "thrown", data: { name: origin.name } })
            },
        }
    },
}

/** The rules of this file, by name. */
export const rules = { "throw-domain-error": throwDomainError } satisfies Rules
/** On at error. */
export const recommended: Recommended = { "starci-be/throw-domain-error": "error" }
