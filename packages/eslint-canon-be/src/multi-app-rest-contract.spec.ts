import test from "node:test"
import assert from "node:assert/strict"
import { appDeclaration } from "../fixtures/app.ts"
import { projectFixture } from "../fixtures/project/tester.ts"
import { ruleTester } from "../fixtures/typed/tester.ts"
import { hfsFromDeclaration } from "./lib/hfs.ts"
import { restDoorNeedsAReason } from "./transport.ts"
import { restRouteDeclared } from "./operations.ts"

const CONTROLLER_CODE = (name: string): string => [
    'import { Controller, Get } from "@nestjs/common"',
    `@Controller("${name}")`,
    `export class ${name}Controller {`,
    "    @Get()",
    "    list(): number {",
    "        return 1",
    "    }",
    "}",
    "",
].join("\n")

const HTTP_MODULE_CODE = (name: string, file: string): string => [
    'import { Module } from "@nestjs/common"',
    `import { ${name}Controller } from "./${file}.controller"`,
    `@Module({ controllers: [${name}Controller] })`,
    `export class ${name}HttpModule {}`,
    "",
].join("\n")

const NEST_COMMON_DTS = [
    "export declare function Controller(prefix?: string): ClassDecorator",
    "export declare function Get(path?: string): MethodDecorator",
    "export declare function Module(meta?: unknown): ClassDecorator",
    "",
].join("\n")

test("multi-app contract: rest microservice exempts its own HTTP features while graphql app enforces rest-door-needs-a-reason and rest-route-declared", (t) => {
    const paymentsCtrl = "src/features/api/payments/transport/http/payments.controller.ts"
    const ordersCtrl = "src/features/api/orders/transport/http/orders.controller.ts"
    const sharedCtrl = "src/features/api/shared/transport/http/shared.controller.ts"
    const appLocalCtrl = "apps/payments-api/src/health.controller.ts"

    const paymentsCode = CONTROLLER_CODE("Payments")
    const ordersCode = CONTROLLER_CODE("Orders")
    const sharedCode = CONTROLLER_CODE("Shared")
    const appLocalCode = CONTROLLER_CODE("AppLocal")

    const apps = [
        { name: "graphql-api", kind: "api", contract: "graphql" },
        { name: "payments-api", kind: "api", contract: "rest" },
    ]

    const files: Record<string, string> = {
        "node_modules/@nestjs/common/index.d.ts": NEST_COMMON_DTS,

        [paymentsCtrl]: paymentsCode,
        "src/features/api/payments/transport/http/payments-http.module.ts": HTTP_MODULE_CODE("Payments", "payments"),
        "src/features/api/payments/index.ts": 'export { PaymentsHttpModule } from "./transport/http/payments-http.module"\n',

        [ordersCtrl]: ordersCode,
        "src/features/api/orders/transport/http/orders-http.module.ts": HTTP_MODULE_CODE("Orders", "orders"),
        "src/features/api/orders/index.ts": 'export { OrdersHttpModule } from "./transport/http/orders-http.module"\n',

        [sharedCtrl]: sharedCode,
        "src/features/api/shared/transport/http/shared-http.module.ts": HTTP_MODULE_CODE("Shared", "shared"),
        "src/features/api/shared/index.ts": 'export { SharedHttpModule } from "./transport/http/shared-http.module"\n',

        [appLocalCtrl]: appLocalCode,

        "apps/payments-api/src/app.module.ts": [
            'import { Module } from "@nestjs/common"',
            'import { PaymentsHttpModule } from "../../../src/features/api/payments"',
            'import { SharedHttpModule } from "../../../src/features/api/shared"',
            "@Module({ imports: [PaymentsHttpModule, SharedHttpModule] })",
            "export class PaymentsAppModule {}",
            "",
        ].join("\n"),

        "apps/graphql-api/src/app.module.ts": [
            'import { Module } from "@nestjs/common"',
            'import { OrdersHttpModule } from "../../../src/features/api/orders"',
            'import { SharedHttpModule } from "../../../src/features/api/shared"',
            "@Module({ imports: [OrdersHttpModule, SharedHttpModule] })",
            "export class GraphqlAppModule {}",
            "",
        ].join("\n"),
    }

    const fixture = projectFixture({
        apps,
        files,
    })
    t.after(fixture.cleanup)

    const hfs = hfsFromDeclaration(appDeclaration("be", { apps }), fixture.root)
    const typedRuleTester = ruleTester({ root: fixture.root, hfs, maxDepth: 0 })

    assert.doesNotThrow(() => {
        typedRuleTester.run("rest-door-needs-a-reason", restDoorNeedsAReason, {
            valid: [
                { filename: fixture.at(paymentsCtrl), code: paymentsCode },
                { filename: fixture.at(appLocalCtrl), code: appLocalCode },
            ],
            invalid: [
                { filename: fixture.at(ordersCtrl), code: ordersCode, errors: [{ messageId: "unjustified" }] },
                { filename: fixture.at(sharedCtrl), code: sharedCode, errors: [{ messageId: "unjustified" }] },
            ],
        })
    })

    assert.doesNotThrow(() => {
        typedRuleTester.run("rest-route-declared", restRouteDeclared, {
            valid: [
                { filename: fixture.at(paymentsCtrl), code: paymentsCode },
            ],
            invalid: [
                { filename: fixture.at(ordersCtrl), code: ordersCode, errors: [{ messageId: "undeclared" }] },
                { filename: fixture.at(sharedCtrl), code: sharedCode, errors: [{ messageId: "undeclared" }] },
            ],
        })
    })
})
