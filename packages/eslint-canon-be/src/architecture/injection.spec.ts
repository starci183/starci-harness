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
import { injectedParamName, injectorShape, injectorTypeMatch, noStringToken, recommended, rules } from "./injection.ts"

const tester = typedTester()

/** A service of a domain owner. */
const SERVICE = at("src/modules/domain/order/order.consumer.ts")
/** A spec beside it. */
const SPEC = at("src/modules/domain/order/order.consumer.spec.ts")
/** A handler of a feature (a different owner from every module). */
const HANDLER = at("src/features/api/shop/application/open.handler.ts")
/** The decorators file of the `platform/clock` owner, at its owner root. */
const DECORATORS = at("src/modules/platform/clock/probe.decorators.ts")
/** The decorators file of the platform database capability, where the one keyed injector lives. */
const DATABASE_DECORATORS = at("src/modules/platform/database/database.decorators.ts")

const COMMON = `import { Inject, forwardRef } from "@nestjs/common"\n`
const CLOCK = `import { InjectClock } from "@modules/platform/clock"\nimport type { Clock } from "@modules/platform/clock"\n`
const LOGGER = `import type { Logger } from "@modules/platform/logging"\n`
/** An injector of a nullable port, declared in place. */
const NULLABLE = `import type { TypedParameterDecorator } from "@modules/platform/composition"\nimport type { Clock } from "@modules/platform/clock"\ndeclare const InjectMaybeClock: () => TypedParameterDecorator<Clock | null>\n`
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

test("injector-type-match: T of the injector is the parameter's type", () => {
    assert.doesNotThrow(() => {
        tester.run("injector-type-match", injectorTypeMatch, {
            valid: [
                { filename: SERVICE, code: `${CLOCK}export class S { constructor(@InjectClock() private readonly clock: Clock) {} }` },
                // an optional dependency keeps its T
                { filename: SERVICE, code: `${CLOCK}export class S { constructor(@InjectClock() private readonly clock: Clock | null) {} }` },
                // an injector of a nullable port (a capability that may be absent) matches a parameter of the same nullable type
                { filename: SERVICE, code: `${NULLABLE}export class S { constructor(@InjectMaybeClock() private readonly clock: Clock | null) {} }` },
                { filename: SERVICE, code: `import { InjectFoo, FooClient } from "@modules/integrations/foo"\nexport class S { constructor(@InjectFoo() foo: FooClient) {} }` },
                // a decorator that is not an injector is not compared
                { filename: SERVICE, code: `${CLOCK}const Marker = (): ParameterDecorator => () => undefined\nexport class S { constructor(@Marker() private readonly clock: Clock) {} }` },
                // a language global augmented by @types/node is not infrastructure
                { filename: HANDLER, code: `/// <reference types="node" />
    export class H { constructor(private readonly names: ReadonlyArray<string>) {} }` },
                // not a constructor
                { filename: SERVICE, code: `${CLOCK}${LOGGER}export class S { run(@InjectClock() logger: Logger): void { logger.info("x") } }` },
            ],
            invalid: [
                { filename: SERVICE, code: `${CLOCK}${LOGGER}export class S { constructor(@InjectClock() private readonly logger: Logger) {} }`, errors: [{ messageId: "mismatch" }] },
                { filename: SERVICE, code: `import { InjectClock as IC } from "@modules/platform/clock"\n${LOGGER}export class S { constructor(@IC() logger: Logger) {} }`, errors: [{ messageId: "mismatch" }] },
                { filename: SERVICE, code: `import { InjectFoo } from "@modules/integrations/foo"\nimport type { Clock } from "@modules/platform/clock"\nexport class S { constructor(@InjectFoo() private readonly clock: Clock) {} }`, errors: [{ messageId: "mismatch" }] },
                { filename: SERVICE, code: `import { InjectClock } from "@modules/platform/clock"\nexport class S { constructor(@InjectClock() private readonly clock) {} }`, errors: [{ messageId: "unannotated" }] },
                // a parameter that drops the null a nullable injector yields would not handle it
                { filename: SERVICE, code: `${NULLABLE}export class S { constructor(@InjectMaybeClock() private readonly clock: Clock) {} }`, errors: [{ messageId: "mismatch" }] },
            ],
        })
    })
})

test("no-string-token: a token is a class or a unique symbol", () => {
    assert.doesNotThrow(() => {
        tester.run("no-string-token", noStringToken, {
            valid: [
                { filename: SERVICE, code: `const T: unique symbol = Symbol("order.thing")\nexport const providers = [{ provide: T, useValue: 1 }]` },
                { filename: SERVICE, code: `import { OrderService } from "@modules/domain/order"\nexport const providers = [{ provide: OrderService, useClass: OrderService }]` },
                // Nest framework tokens exported by @nestjs/core (default-deny itself requires APP_GUARD)
                { filename: SERVICE, code: `import { APP_GUARD, APP_FILTER, APP_PIPE, APP_INTERCEPTOR } from "@nestjs/core"
    export const providers = [{ provide: APP_GUARD, useClass: Object }, { provide: APP_FILTER, useClass: Object }, { provide: APP_PIPE, useClass: Object }, { provide: APP_INTERCEPTOR, useClass: Object }]` },
                { filename: SERVICE, code: `import { APP_GUARD as GUARD } from "@nestjs/core"
    export const providers = [{ provide: GUARD, useClass: Object }]` },
                { filename: SERVICE, code: `import * as core from "@nestjs/core"
    export const providers = [{ provide: core.APP_GUARD, useClass: Object }]` },
                // an entity manager token built per database name, passed to injector
                { filename: DECORATORS, code: `import { injector } from "@modules/platform/composition"
import type { EntityManager } from "typeorm"
const entityManagerToken = (name: string): symbol => Symbol(name)
export const build = (name: string) => injector<EntityManager>(entityManagerToken(name))` },
                { filename: DECORATORS, code: `import { injector } from "@modules/platform/composition"\nimport type { Clock } from "@modules/platform/clock"\nimport { CLOCK } from "@modules/platform/clock"\nexport const build = () => injector<Clock>(CLOCK)` },
            ],
            invalid: [
                { filename: SERVICE, code: `${COMMON}export class S { constructor(@Inject("X") private readonly x: string) {} }`, errors: [{ messageId: "string" }] },
                { filename: SERVICE, code: `${COMMON}export class S { constructor(@Inject(\`X\`) private readonly x: string) {} }`, errors: [{ messageId: "string" }] },
                // a local constant named like a Nest token is still a string
                { filename: SERVICE, code: `const APP_GUARD = "APP_GUARD"
    export const providers = [{ provide: APP_GUARD, useClass: Object }]`, errors: [{ messageId: "string" }] },
                // a string constant is still a string
                { filename: SERVICE, code: `${COMMON}const TOKEN = "X"\nexport class S { constructor(@Inject(TOKEN) private readonly x: string) {} }`, errors: [{ messageId: "string" }] },
                { filename: SERVICE, code: `import { Inject as I } from "@nestjs/common"\nexport class S { constructor(@I("X") private readonly x: string) {} }`, errors: [{ messageId: "string" }] },
                { filename: SERVICE, code: `export const providers = [{ provide: "X", useValue: 1 }]`, errors: [{ messageId: "string" }] },
                { filename: SERVICE, code: `export const providers = [{ provide: \`X\`, useValue: 1 }]`, errors: [{ messageId: "string" }] },
                { filename: DECORATORS, code: `import { injector } from "@modules/platform/composition"\nimport type { Clock } from "@modules/platform/clock"\nexport const build = () => injector<Clock>("clock")`, errors: [{ messageId: "string" }] },
            ],
        })
    })
})

test("injected-param-name: a port the paramNames table names is named the same way in every class", () => {
    const INJ = `import { Injectable } from "@nestjs/common"\n`
    const EM = `import type { EntityManager } from "typeorm"\nimport { Inject } from "@nestjs/common"\nconst T: unique symbol = Symbol("shop.em")\n`
    const OPTIONS = `import type { PlatformOptions } from "@modules/platform/config/platform.options"\n`
    assert.doesNotThrow(() => {
        tester.run("injected-param-name", injectedParamName, {
            valid: [
                { filename: HANDLER, code: `${INJ}${CLOCK}@Injectable()\nexport class H { constructor(@InjectClock() private readonly clock: Clock) {} }` },
                // a connection-qualified manager, and the plain one
                { filename: HANDLER, code: `${INJ}${EM}@Injectable()\nexport class H { constructor(@Inject(T) private readonly entityManager: EntityManager, @Inject(T) private readonly orderEntityManager: EntityManager) {} }` },
                // options are `options`, or `<owner>Options` beside another
                { filename: HANDLER, code: `${INJ}${EM}${OPTIONS}@Injectable()\nexport class H { constructor(@Inject(T) private readonly options: PlatformOptions, @Inject(T) private readonly platformOptions: PlatformOptions) {} }` },
                // a type the table does not name is free to be named for what it is
                { filename: HANDLER, code: `${INJ}${EM}import type { Readable } from "node:stream"\n@Injectable()\nexport class H { constructor(@Inject(T) private readonly source: Readable) {} }` },
                // a class the container does not build, and a parameter that injects nothing
                { filename: HANDLER, code: `${CLOCK}export class Adapter { constructor(private readonly time: Clock) {} }` },
                { filename: HANDLER, code: `${INJ}${CLOCK}@Injectable()\nexport class H { constructor(private readonly ids: Array<number>) {} }` },
            ],
            invalid: [
                { filename: HANDLER, code: `${INJ}${CLOCK}@Injectable()\nexport class H { constructor(@InjectClock() private readonly time: Clock) {} }`, errors: [{ messageId: "name" }] },
                { filename: HANDLER, code: `${INJ}${EM}@Injectable()\nexport class H { constructor(@Inject(T) private readonly em: EntityManager) {} }`, errors: [{ messageId: "name" }] },
                // the name must be the whole suffix applied to something, not the bare suffix word of another case
                { filename: HANDLER, code: `${INJ}${EM}${OPTIONS}@Injectable()\nexport class H { constructor(@Inject(T) private readonly settings: PlatformOptions) {} }`, errors: [{ messageId: "name" }] },
                // a spec is not exempt
                { filename: SPEC, code: `${INJ}${CLOCK}@Injectable()\nexport class H { constructor(@InjectClock() private readonly now: Clock) {} }`, errors: [{ messageId: "name" }] },
            ],
        })
    })
})
