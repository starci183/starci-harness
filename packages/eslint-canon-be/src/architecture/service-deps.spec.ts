/**
 * Twin tests for the service-dependency rules (`be-unnamed-data-access` `no-repository-class`, `be-raw-inject` `provider-param-token`, `be-source-form`
 * `no-test-double-in-source`).
 *
 *   node --test src/architecture/service-deps.spec.ts
 *
 * Every case is a virtual file under the typed fixture root: slots come from the path, `EntityManager`, `Repository`,
 * `DataSource` from the `typeorm` stub and the Nest decorators from the `@nestjs/common` stub.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { doubleWordOf, providerParamToken, rules } from "./service-deps.ts"
import { at, typedTester } from "../../fixtures/typed/tester.ts"

const tester = typedTester()

const SERVICE = at("src/modules/domain/order/order.service.ts")
const SERVICE_SPEC = at("src/modules/domain/order/order.service.spec.ts")
const HANDLER = at("src/features/api/checkout/application/place.handler.ts")

const NEST = 'import { Injectable } from "@nestjs/common"\n'
const provider = (parameter: string, head = "") =>
    `${NEST}${head}\ndeclare const InjectTimeout: () => ParameterDecorator\nabstract class Port { abstract run(): void }\nclass Clock {}\n@Injectable()\nclass S { constructor(${parameter}) {} }`

test("every rule this law declares is exported under its published name", () => {
    for (const [name, rule] of Object.entries(rules)) assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
})

test("`be-raw-inject`: a provider's constructor parameter is a class token or carries an Inject<Thing>()", () => {
    assert.doesNotThrow(() => { tester.run("provider-param-token", providerParamToken, {
        valid: [
            { filename: SERVICE, code: provider("private readonly clock: Clock") },
            // an abstract class is the token of a port
            { filename: SERVICE, code: provider("private readonly port: Port") },
            // a named-token injector makes any type resolvable
            { filename: SERVICE, code: provider("@InjectTimeout() private readonly timeoutMs: number") },
            { filename: SERVICE, code: provider("@InjectTimeout() private readonly lookup: ReadonlyMap<string, number>") },
            { filename: SERVICE, code: provider("") },
            // a class no Nest decorator marks is not a provider: an error, an entity, a value object
            { filename: SERVICE, code: "export class BadInput { constructor(readonly message: string, readonly retries: number) {} }" },
        ],
        invalid: [
            { filename: SERVICE, code: provider("private readonly timeoutMs: number"), errors: [{ messageId: "untokened" }] },
            { filename: SERVICE, code: provider("private readonly prefix: string"), errors: [{ messageId: "untokened" }] },
            { filename: SERVICE, code: provider("private readonly lookup: ReadonlyMap<string, number>"), errors: [{ messageId: "untokened" }] },
            { filename: SERVICE, code: provider("private readonly lookup: Map<string, number>"), errors: [{ messageId: "untokened" }] },
            // an interface has no runtime identity
            { filename: SERVICE, code: provider("private readonly options: Options", "interface Options { readonly retries: number }"), errors: [{ messageId: "untokened" }] },
            // a union hides the class from the emitted metadata
            { filename: SERVICE, code: provider("private readonly clock: Clock | null"), errors: [{ messageId: "untokened" }] },
            // a type alias of a class is not the class
            { filename: SERVICE, code: provider("private readonly clock: Aliased", "type Aliased = Clock | undefined"), errors: [{ messageId: "untokened" }] },
            { filename: SERVICE, code: provider("private readonly handler: () => void"), errors: [{ messageId: "untokened" }] },
            { filename: SERVICE, code: provider("private readonly loose"), errors: [{ messageId: "unannotated" }] },
            // a controller is a provider too
            { filename: HANDLER, code: `import { Controller } from "@nestjs/common"\n@Controller()\nclass C { constructor(private readonly limit: number) {} }`, errors: [{ messageId: "untokened" }] },
            // a spec is not exempt
            { filename: SERVICE_SPEC, code: provider("private readonly timeoutMs: number"), errors: [{ messageId: "untokened" }] },
        ],
    }) })
})

test("the double marker is a whole word of the identifier, never a substring", () => {
    assert.equal(doubleWordOf("MockExpertAgentService"), "Mock")
    assert.equal(doubleWordOf("makeFakeCatalog"), "Fake")
    assert.equal(doubleWordOf("HTTPStubAdapter"), "Stub")
    assert.equal(doubleWordOf("FAKE_CLOCK"), "FAKE")
    assert.equal(doubleWordOf("Faker"), null)
    assert.equal(doubleWordOf("Mockingbird"), null)
    assert.equal(doubleWordOf("Stubborn"), null)
})
