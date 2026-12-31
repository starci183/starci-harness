/**
 * `tests-no-override`: below `src/tests` nothing of the app is replaced. Its own services run real, and an outside service is a fake at the network edge
 * (`world.fake.<provider>`), so signing, parsing and retry are tested too. The other right way, a provider overridden in the container, is not ours.
 */
import { hfsOf } from "../lib/hfs.ts"
import { nameOrValue } from "../lib/ast.ts"
import { variableOf } from "../lib/names.ts"
import type { Context, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"

/** Every test slot under `src/tests/`. */
const UNDER_TESTS = new Set<string | null>(["be.tests.fixtures", "be.tests.integration", "be.tests.e2e", "be.tests.contract", "be.tests.world"])

const OVERRIDES = new Set(["overrideProvider", "overrideModule", "overrideGuard", "overrideInterceptor", "overrideFilter", "overridePipe"])

/** Whether the token is declared in this file, so that nothing of the app stands behind it. */
const isOwnToken = (context: Context, token: Node): boolean =>
    token.type === "Identifier" && (variableOf(context, token)?.defs ?? []).some((definition) => definition.type !== "ImportBinding")

/** Refuses `.override*(`, a provider object with `useValue` for a token of the app, and `jest.mock(` below `src/tests`. */
export const testsNoOverride: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "Nothing under src/tests overrides a provider: external services are the world's network fakes." },
        schema: [],
        messages: {
            override: "`{{what}}` replaces a provider under `src/tests`. Nothing is overridden: a service of the repository's stack runs real (`world.infra.<service>` fails it on purpose) and an external SaaS is a network fake of the world (`world.fake.<provider>`, fixtures under `src/tests/world/fakes/`), so the integration's own signing, parsing and retry code runs.",
        },
    },
    create(context) {
        if (!UNDER_TESTS.has(hfsOf(context).slotOf(context.filename))) return {}
        return {
            CallExpression(node) {
                const callee = node.callee
                if (callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier") return
                if (OVERRIDES.has(callee.property.name)) context.report({ node, messageId: "override", data: { what: callee.property.name } })
                else if (callee.object.type === "Identifier" && callee.object.name === "jest" && callee.property.name === "mock") context.report({ node, messageId: "override", data: { what: "jest.mock" } })
            },
            Property(node) {
                const key = node.key.type === "Identifier" ? node.key.name : "value" in node.key ? node.key.value : undefined
                if (key !== "useValue" || node.parent.type !== "ObjectExpression") return
                const provide = node.parent.properties.find((property) => property.type === "Property" && nameOrValue(property.key) === "provide")
                if (provide?.type === "Property" && !isOwnToken(context, provide.value)) context.report({ node, messageId: "override", data: { what: "useValue" } })
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "tests-no-override": testsNoOverride,
} satisfies Rules

/** Every rule of this law ships at `error`. */
export const recommended: Recommended = {
    "starci-be/tests-no-override": "error",
}
