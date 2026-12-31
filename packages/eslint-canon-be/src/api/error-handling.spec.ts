import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { throwDomainError } from "./error-handling.ts"

const SERVICE = at("src/modules/domain/order/order.service.ts")
const PLATFORM = at("src/modules/platform/errors/fault.policy.ts")
const SPEC = at("src/modules/domain/order/order.service.spec.ts")

test("throw-domain-error: product code throws the error class of a module, with a code", () => {
    plainTester().run("throw-domain-error", throwDomainError, {
        valid: [
            { filename: SERVICE, code: 'import { OrderError, OrderErrorCode } from "./errors/order.error"\nthrow new OrderError({ code: OrderErrorCode.Closed })' },
            { filename: SERVICE, code: 'import { HttpError } from "@modules/platform/http"\nthrow new HttpError({ code: "late" })' },
            { filename: SERVICE, code: "try { run() } catch (error) { throw error }" },
            { filename: SERVICE, code: 'import { Error } from "./errors/order.error"\nthrow new Error()' },
            { filename: PLATFORM, code: 'import { BadRequestException } from "@nestjs/common"\nthrow new BadRequestException()' },
            { filename: SPEC, code: 'throw new Error("the network is down")' },
        ],
        invalid: [
            { filename: SERVICE, code: 'throw new Error("the order is closed")', errors: [{ messageId: "thrown", data: { name: "Error" } }] },
            { filename: at("src/features/api/checkout/application/start.handler.ts"), code: 'throw new TypeError("no cart")', errors: [{ messageId: "thrown" }] },
            { filename: SERVICE, code: 'import { NotFoundException as Missing } from "@nestjs/common"\nthrow new Missing()', errors: [{ messageId: "thrown", data: { name: "NotFoundException" } }] },
            { filename: SERVICE, code: 'import { GraphQLError } from "graphql"\nthrow new GraphQLError("no")', errors: [{ messageId: "thrown" }] },
        ],
    })
})
