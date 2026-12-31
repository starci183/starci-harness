/**
 * Twin tests for the operation table law (`be-operation-contract` `BE_OPERATION_CONTRACT`).
 *
 *   node --test src/api/operations.spec.ts
 *
 * Typed cases over the fixture repository (`fixtures/typed`): the platform capability `operations` declares the canon types
 * (`OperationContract`, `query`, `mutation`, `defineOperations`, `OperationRequest`, `OperationReply`).
 */
// proves: BE_REST_ROUTE_UNDECLARED
// proves: BE_REST_ROUTE_UNDECLARED
import assert from "node:assert/strict"
import test from "node:test"
import { at, typedTester } from "../../fixtures/typed/tester.ts"
import { operationRouteDrivenByTable, recommended, rules } from "./operations.ts"

const tester = typedTester()
const TABLE = at("src/features/api/plan/plan.operations.ts")
const CONTROLLER = at("src/features/api/plan/transport/http/plan-operations.controller.ts")

test("the law ships two rules, all at error", () => {
    assert.deepEqual(Object.keys(rules), ["operation-table-schemas", "operation-route-driven-by-table"])
    assert.deepEqual(Object.values(recommended), ["error", "error"])
})

const ROUTE_HEAD = `import { Body, Controller, Post } from "@nestjs/common"\nimport { defineOperations, query, OperationValidationPolicy } from "@modules/platform/operations"\nimport { PlanInputSchema, PlanOutputSchema } from "@modules/platform/operations/plan.schema"\nimport type { OperationReply, OperationRequest } from "@modules/platform/operations"\nexport const OPERATIONS = defineOperations({ "plan.read@1": query({ input: PlanInputSchema, output: PlanOutputSchema }) })\nexport const OTHER = defineOperations({ "plan.other@1": query({ input: PlanInputSchema, output: PlanOutputSchema }) })\nexport type Table = typeof OPERATIONS\n`

test("operation-route-driven-by-table: a route takes OperationRequest<Table> and answers Promise<OperationReply<Table>> of one table", () => {
    assert.doesNotThrow(() => {
        tester.run("operation-route-driven-by-table", operationRouteDrivenByTable, {
            valid: [
                { filename: CONTROLLER, code: `${ROUTE_HEAD}@Controller("api/v1")\nexport class C { @Post("operations") async handle(@Body(new OperationValidationPolicy(OPERATIONS)) request: OperationRequest<Table>): Promise<OperationReply<Table>> { return null as never } }` },
                // a route that touches no operation type is not an operation route
                { filename: CONTROLLER, code: `import { Body, Controller, Post } from "@nestjs/common"\nclass PayRequest { id!: string }\n@Controller("pay")\nexport class C { @Post() async pay(@Body() body: PayRequest): Promise<PayRequest> { return body } }` },
                // outside a transport slot nothing is judged
                { filename: TABLE, code: `${ROUTE_HEAD}export class C { @Post("operations") async handle(@Body() request: OperationRequest<Table>): Promise<{ readonly ok: boolean }> { return { ok: true } } }` },
            ],
            invalid: [
                { filename: CONTROLLER, code: `${ROUTE_HEAD}@Controller("api/v1")\nexport class C { @Post("operations") async handle(@Body() request: OperationRequest<Table>): Promise<{ readonly ok: boolean }> { return { ok: true } } }`, errors: [{ messageId: "half" }] },
                { filename: CONTROLLER, code: `${ROUTE_HEAD}class Ask { id!: string }\n@Controller("api/v1")\nexport class C { @Post("operations") async handle(@Body() request: Ask): Promise<OperationReply<Table>> { return null as never } }`, errors: [{ messageId: "half" }] },
                { filename: CONTROLLER, code: `${ROUTE_HEAD}@Controller("api/v1")\nexport class C { @Post("operations") async handle(@Body() request: OperationRequest<Table>): Promise<OperationReply<typeof OTHER>> { return null as never } }`, errors: [{ messageId: "table" }] },
                // a body no table-bound policy validates: the alias leaves no class for the global pipe
                { filename: CONTROLLER, code: `${ROUTE_HEAD}@Controller("api/v1")\nexport class C { @Post("operations") async handle(@Body() request: OperationRequest<Table>): Promise<OperationReply<Table>> { return null as never } }`, errors: [{ messageId: "validation" }] },
            ],
        })
    })
})

test("the message of a half-typed route names the missing side", () => {
    assert.match(operationRouteDrivenByTable.meta.messages.half ?? "", /OperationRequest<Table>/)
})
