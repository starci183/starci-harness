/**
 * The rules that hold the test layout (catalog `be-test-topology` `BE_TEST_TOPOLOGY`).
 *
 * Unit specs sit beside their subject. Everything else lives under `src/tests/`, one folder per kind:
 *   - `world/`        the ONLY test infrastructure (slot `be.tests.world`): `global-setup.ts` starts (or attaches to) the stack
 *                     the repository declares in `.starcistacks/<env>` (the test-world library) - every service of it runs
 *                     REAL behind toxiproxy - and runs the migrations once over the cli app's connections; `use-test-world.ts` exports
 *                     `useTestWorld({ apps } | { modules })` -> `world.apps.<name>.api`, `world.db.<connection>`,
 *                     `world.infra.<service>` (`latency(ms)`, `cut()`, `restore()` on the real service),
 *                     `world.fake.<provider>` (network-edge fakes of external SaaS with failNext/replayWebhook/delay),
 *                     `world.waitFor`; `fakes/<provider>/` holds the fake servers and payload fixtures.
 *   - `fixtures/`     typed doubles and builders.
 *   - `integration/`  `<capability>/*.integration-spec.ts`, `useTestWorld({ modules })`, real database, no HTTP.
 *   - `e2e/`          `<area>/*.e2e-spec.ts`, `useTestWorld({ apps })`.
 *   - `contract/`     `<provider>/*.contract-spec.ts`, provider sandboxes, run only by `test:contract`.
 * Folder and suffix agree by construction: a file whose suffix does not match its folder matches no slot (`slot-undeclared`).
 *
 * Receivers and origins are judged by type and by the slot of their declaring file, never by name.
 */
import { hfsOf } from "../lib/hfs.ts"
import { nameOrValue } from "../lib/ast.ts"
import type { Recommended, RuleModule, Rules } from "../lib/rule.ts"

/** Every test slot under `src/tests/` except the world, where the infrastructure lives. */
const OUTSIDE_WORLD = new Set<string | null>(["be.tests.fixtures", "be.tests.integration", "be.tests.e2e", "be.tests.contract"])
/** Every test slot under `src/tests/`. */
const UNDER_TESTS = new Set<string | null>([...OUTSIDE_WORLD, "be.tests.world"])

const OVERRIDES = new Set(["overrideProvider", "overrideModule", "overrideGuard", "overrideInterceptor", "overrideFilter", "overridePipe"])

/**
 * Nothing under `src/tests/` overrides the DI container: the repository's own services run real (`world.infra.<service>`) and
 * external SaaS are network-edge fakes of the world (`world.fake.<provider>`), so our integrations' signing, parsing and retry code runs. Refused: `.override*(`, a provider
 * object with `useValue`, and `jest.mock(`.
 */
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
                if (node.parent.properties.some((p) => p.type === "Property" && nameOrValue(p.key) === "provide")) context.report({ node, messageId: "override", data: { what: "useValue" } })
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
