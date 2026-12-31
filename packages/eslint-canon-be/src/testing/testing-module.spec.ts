import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { specBuildsWithTestingModule } from "./testing-module.ts"

const SPEC = at("src/modules/domain/order/order.service.spec.ts")
const HEAD = 'import { Test } from "@nestjs/testing"\nimport { OrderService } from "./order.service"\nimport { Money } from "./money"\n'

test("spec-builds-with-testing-module: the subject of a service spec comes from the testing module", () => {
    plainTester().run("spec-builds-with-testing-module", specBuildsWithTestingModule, {
        valid: [
            { filename: SPEC, code: `${HEAD}const moduleRef = await Test.createTestingModule({ providers: [OrderService] }).compile()\nconst subject = moduleRef.get(OrderService)\nconst price = new Money(5)` },
            { filename: at("src/modules/domain/order/order.policy.spec.ts"), code: 'import { OrderPolicy } from "./order.policy"\nnew OrderPolicy()' },
            { filename: at("src/modules/platform/logging/json-logger.service.spec.ts"), code: 'import { JsonLogger } from "./json-logger.service"\nnew JsonLogger(stream)' },
        ],
        invalid: [
            { filename: SPEC, code: `${HEAD}const subject = new OrderService(fakes)`, errors: [{ messageId: "built", data: { name: "OrderService" } }] },
            { filename: at("src/modules/domain/order/order.service.refunds.spec.ts"), code: `${HEAD}const subject = new OrderService(fakes)`, errors: [{ messageId: "built" }] },
            { filename: at("src/features/api/checkout/application/start.handler.spec.ts"), code: 'import { StartHandler } from "./start.handler"\nnew StartHandler()', errors: [{ messageId: "built" }] },
        ],
    })
})
