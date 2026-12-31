/**
 * Twin tests for the injection rules (`be-raw-inject`).
 *
 *   node --test src/architecture/injection.spec.ts
 *
 * Every case is typed: the filename decides the slot, and the imports resolve to the fixture repository under
 * `fixtures/typed` (the injector builder in `platform/composition`, the `Clock` port in `platform/clock`, a domain
 * service, a platform service, a local `InjectFoo` and the package stubs). The loophole shapes are here on purpose:
 * renamed and namespace imports, an alias variable, a lookalike name, a spec file, property injection.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, typedTester } from "../../fixtures/typed/tester.ts"
import { injectorShape, recommended, rules } from "./injection.ts"

const tester = typedTester()

/** A service of a domain owner. */
const SERVICE = at("src/modules/domain/order/order.consumer.ts")
/** The decorators file of the `platform/clock` owner, at its owner root. */
const DECORATORS = at("src/modules/platform/clock/probe.decorators.ts")
/** The decorators file of the platform database capability, where the one keyed injector lives. */
const DATABASE_DECORATORS = at("src/modules/platform/database/database.decorators.ts")
const SHAPE_HEAD = `import { injector } from "@modules/platform/composition"
import type { TypedParameterDecorator } from "@modules/platform/composition"
import type { Clock } from "@modules/platform/clock"
import type { Logger } from "@modules/platform/logging"
`

test("every rule of the law is published and ships at error", () => {
    for (const [name, rule] of Object.entries(rules)) {
        assert.ok(rule?.meta && rule.create, `${name} is not a rule`)
        assert.equal(recommended[`starci-be/${name}`], "error", `${name} is not at error`)
    }
    assert.equal(Object.keys(rules).length, Object.keys(recommended).length)
})

test("injector-shape: zero-arg, typed, built with injector<T>, documented, over a unique symbol", () => {
    assert.doesNotThrow(() => {
        tester.run("injector-shape", injectorShape, {
            valid: [
                {
                    filename: DECORATORS,
                    code: `${SHAPE_HEAD}
    /** Token of the Clock port. */
    export const CLOCK: unique symbol = Symbol("platform.clock")
    
    /** Injects the Clock port. Parameter type: Clock. */
    export const InjectClock = (): TypedParameterDecorator<Clock> => injector<Clock>(CLOCK)`,
                },
                {
                    filename: DECORATORS,
                    code: `${SHAPE_HEAD}
    /** Token of the Clock port. */
    export const CLOCK: unique symbol = Symbol("platform.clock")
    
    /** Injects the Clock port. Parameter type: Clock. */
    export function InjectClock(): TypedParameterDecorator<Clock> {
        return injector<Clock>(CLOCK)
    }`,
                },
                // the one keyed injector: InjectEntityManagerOf(name) of the platform database capability
                {
                    filename: DATABASE_DECORATORS,
                    code: `import { injector } from "@modules/platform/composition"
    import type { TypedParameterDecorator } from "@modules/platform/composition"
    import type { EntityManager } from "typeorm"
    declare const entityManagerToken: (name: string) => symbol
    /** Injects the shared EntityManager of the named database. Parameter type: EntityManager. */
    export const InjectEntityManagerOf = (name: string): TypedParameterDecorator<EntityManager> => injector<EntityManager>(entityManagerToken(name))`,
                },
                // a module provider that is a class, and one that is a unique symbol token
                { filename: SERVICE, code: `import { OrderService } from "@modules/domain/order"\nconst T: unique symbol = Symbol("order.thing")\nexport const providers = [{ provide: OrderService, useClass: OrderService }, { provide: T, useValue: 1 }]` },
                // a file that is not a decorators file may declare a helper that merely starts with inject
                { filename: SERVICE, code: `export const injectAll = (): number => 1` },
            ],
            invalid: [
                // no JSDoc (a line comment is not one)
                {
                    filename: DECORATORS,
                    code: `${SHAPE_HEAD}
    const CLOCK: unique symbol = Symbol("platform.clock")
    // Injects the Clock port.
    export const InjectClock = (): TypedParameterDecorator<Clock> => injector<Clock>(CLOCK)`,
                    errors: [{ messageId: "jsdoc" }],
                },
                // JSDoc that does not name T
                {
                    filename: DECORATORS,
                    code: `${SHAPE_HEAD}
    const CLOCK: unique symbol = Symbol("platform.clock")
    /** Injects the thing. */
    export const InjectClock = (): TypedParameterDecorator<Clock> => injector<Clock>(CLOCK)`,
                    errors: [{ messageId: "jsdoc" }],
                },
            ],
        })
    })
})
