/**
 * `spec-builds-with-testing-module`: the spec of a service or a handler takes its subject from `Test.createTestingModule({ providers: [...] })`, so the
 * decorators and tokens it is wired by in the app are part of what is tested. The other right way, `new OrderService(fakes)`, is not ours: a parameter
 * added or moved then goes by unseen until the app starts.
 *
 * Domain, integration and feature code is judged. `platform/` is not: an app builds some of its services by hand before Nest exists.
 *
 * WHAT IT LETS THROUGH: a subject built by a helper of another file.
 */
import { hfsOf } from "../lib/hfs.ts"
import { originOf } from "../lib/names.ts"
import type { Recommended, RuleModule, Rules } from "../lib/rule.ts"

const JUDGED_TIERS: ReadonlySet<string | null> = new Set(["domain", "integrations", "feature"])

/** The name of the subject's file: `order.service` for `order.service.spec.ts` and for its split `order.service.refunds.spec.ts`. */
const subjectOf = (filename: string): string | undefined => /([^/\\]+\.(?:service|handler))(?:\.[a-z0-9-]+)?\.spec\.ts$/.exec(filename)?.[1]

/** The testing module builds the subject. */
export const specBuildsWithTestingModule: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "The spec of a service or handler takes its subject from a testing module, never from `new`." },
        schema: [],
        messages: {
            built: "`new {{name}}()` skips the decorators and tokens the app wires it by. Build it with `Test.createTestingModule({ providers: [{{name}}, { provide: TOKEN, useValue: double }] }).compile()` and take it with `moduleRef.get({{name}})`.",
        },
    },
    create(context) {
        const subject = subjectOf(context.filename)
        if (subject === undefined || !JUDGED_TIERS.has(hfsOf(context).tierOf(context.filename) ?? null)) return {}
        return {
            NewExpression(node) {
                const origin = originOf(context, node.callee)
                if (origin?.kind === "import" && origin.from === `./${subject}`) context.report({ node, messageId: "built", data: { name: origin.name } })
            },
        }
    },
}

/** The rules of this file, by name. */
export const rules = { "spec-builds-with-testing-module": specBuildsWithTestingModule } satisfies Rules
/** On at error. */
export const recommended: Recommended = { "starci-be/spec-builds-with-testing-module": "error" }
