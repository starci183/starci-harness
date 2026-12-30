// The door molds over the test folders in a whole run: the product's tsconfig leaves them out, so they are typed under their own.
import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { archFixture, runArch } from "../../../../test/helpers/hfs-arch-fixture.mts"

const E2E = "src/tests/e2e/checkout/purchase.e2e-spec.ts"
const INTEGRATION = "src/tests/integration/order/place-order.integration-spec.ts"
const compilerOptions = { target: "ES2022", module: "ESNext", moduleResolution: "Bundler", noEmit: true, types: [], experimentalDecorators: true }

const judged = (t: Pick<TestContext, "after">, ownTsconfig: boolean) => runArch(archFixture(t, { declaration: { patterns: ["event-bus"] }, files: {
    "tsconfig.json": JSON.stringify({ compilerOptions, include: ["src/**/*", "apps/**/*"], exclude: ["src/tests"] }),
    // The alias the test folders write exists only in their own tsconfig.
    ...(ownTsconfig ? { "src/tests/tsconfig.json": JSON.stringify({ compilerOptions: { ...compilerOptions, paths: { "@app/*": ["../*"] } }, include: ["**/*"] }) } : {}),
    "src/features/api/checkout/application/start-checkout.handler.ts": "export class StartCheckoutHandler { async handle(): Promise<void> {} }\n",
    [E2E]: [
        "import OpenAI from \"openai\"",
        "import { StartCheckoutHandler } from \"@app/features/api/checkout/application/start-checkout.handler\"",
        "declare const anything: StartCheckoutHandler",
        "export const run = async () => [new OpenAI(), await anything.handle()]",
        "",
    ].join("\n"),
    [INTEGRATION]: "declare function useTestWorld(options: object): object\nconst spec = { modules: [] }\nexport const world = useTestWorld(spec)\n",
} })).violations

const at = (violations: ReturnType<typeof runArch>["violations"], code: string, path: string) =>
    violations.filter(item => item.ruleId === code && item.path === path)

for (const [name, ownTsconfig] of [["under their own tsconfig", true], ["that no tsconfig names", false]] as const) {
    test(`a whole run judges the test folders ${name}`, t => {
        const violations = judged(t, ownTsconfig)
        assert.equal(at(violations, "BE_TEST_TOPOLOGY", INTEGRATION).length, 1, "test-world-shape")
        const quality = at(violations, "BE_SPEC_QUALITY", E2E).map(item => item.message)
        assert.ok(quality.some(message => /model|provider|openai/i.test(message)), `no-model-call-in-e2e: ${quality.join(" | ")}`)
        // the actor is known by its type, which only the alias of the tests' tsconfig leads to
        if (ownTsconfig) assert.ok(quality.some(message => message.includes("StartCheckoutHandler") || message.includes(".handle()")), `e2e-uses-production-transport: ${quality.join(" | ")}`)
    })
}

test("a whole run knows the JSON scalar through a re-export of the repository", t => {
    const RESOLVER = "src/features/api/plan/transport/graphql/plan.resolver.ts"
    const violations = runArch(archFixture(t, { files: {
        "tsconfig.json": JSON.stringify({ compilerOptions: { ...compilerOptions, baseUrl: ".", paths: { "@modules/*": ["./src/modules/*"] } }, include: ["src/**/*", "apps/**/*"] }),
        "../node_modules/graphql-scalars/index.d.ts": "export declare const GraphQLJSON: object\n",
        "src/modules/platform/graphql/graphql.type.ts": "export { GraphQLJSON as AnyJson } from \"graphql-scalars\"\n",
        [RESOLVER]: "import { AnyJson } from \"@modules/platform/graphql/graphql.type\"\nexport const x = AnyJson\n",
    } })).violations
    assert.equal(at(violations, "BE_TRANSPORT_SHAPE", RESOLVER).filter(item => item.message.includes("JSON scalar")).length, 1)
})
