/**
 * Twin tests for the module-shape rules (`be-module-shape`).
 *
 *   node --test src/architecture/module-shape.spec.ts
 *
 * Type-aware cases use the fixture repository in `fixtures/typed`: `CatalogModule` and `OrderModule` are modules of
 * other owners, `CheckoutModule` the application module of the `checkout` feature.
 */
// proves: BE_MODULE_DEFINITION_MISSING
import assert from "node:assert/strict"
import test from "node:test"
import { at, typedTester } from "../../fixtures/typed/tester.ts"
import { noModuleLet, noNewInjectable, rules } from "./module-shape.ts"

const tester = typedTester()
const MODULE = at("src/modules/domain/plan/plan.module.ts")

test("every rule this law declares is exported as a rule", () => {
    for (const [name, rule] of Object.entries(rules)) {
        assert.ok(rule?.meta && typeof rule.create === "function", `${name} is not a rule`)
    }
})

const ORDER = 'import { CommandHandler } from "@nestjs/cqrs"\nimport { OrderProvider, PlainGuard, ReportService } from "@modules/domain/order"\n'

test("a provider is built by the container, not by new", () => {
    assert.doesNotThrow(() => {
        tester.run("no-new-injectable", noNewInjectable, {
            valid: [
                { filename: MODULE, code: "const p = new Map()" },
                { filename: MODULE, code: "const c = new AbortController()" },
                // named like a provider, declared as a plain class: the declaration decides
                { filename: MODULE, code: `${ORDER}const r = new ReportService()\nconst g = new PlainGuard()` },
                // a spec constructs its subject with typed doubles
                { filename: at("src/modules/domain/plan/plan.service.spec.ts"), code: `${ORDER}const s = new OrderProvider()` },
                { filename: at("src/tests/e2e/plan/plan.e2e-spec.ts"), code: `${ORDER}const s = new OrderProvider()` },
            ],
            invalid: [
                { filename: MODULE, code: `${ORDER}const s = new OrderProvider()`, errors: [{ messageId: "construct" }] },
                // an alias is resolved to the class it names
                { filename: MODULE, code: 'import { OrderProvider as Svc } from "@modules/domain/order"\nconst s = new Svc()', errors: [{ messageId: "construct" }] },
                // a local provider declaration
                { filename: MODULE, code: '@Injectable()\nclass LocalThing {}\nconst t = new LocalThing()', errors: [{ messageId: "construct" }] },
                { filename: MODULE, code: '@CommandHandler(X)\nclass DoIt {}\nconst t = new DoIt()', errors: [{ messageId: "construct" }] },
                { filename: MODULE, code: '@Controller()\nclass Ctl {}\nconst t = new Ctl()', errors: [{ messageId: "construct" }] },
            ],
        })
    })
})

test("no mutable state at module scope", () => {
    assert.doesNotThrow(() => {
        tester.run("no-module-let", noModuleLet, {
            valid: [{ filename: MODULE, code: "const x = 1; function f() { let y = 2; return y }" }],
            invalid: [
                { filename: MODULE, code: "let counter = 0", errors: [{ messageId: "mutable" }] },
                { filename: MODULE, code: "export let cache = new Map()", errors: [{ messageId: "mutable" }] },
                { filename: MODULE, code: "var counter = 1", errors: [{ messageId: "mutable" }] },
                { filename: at("src/modules/domain/plan/plan.service.spec.ts"), code: "let shared = 1", errors: [{ messageId: "mutable" }] },
            ],
        })
    })
})
