/** Proofs for the typed operation table and its HTTP route (`be-operation-contract`). */
// proves: BE_OPERATION_CONTRACT
// proves: BE_OPERATION_CONTRACT
import test from "node:test"
import { appDeclaration } from "../../fixtures/app.ts"
import { BE_DECLARATION, TYPED_ROOT, at, ruleTester } from "../../fixtures/typed/tester.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { operationRouteDrivenByTable } from "./operations.ts"
const CONTROLLER = at("src/features/api/plan/transport/http/plan-operations.controller.ts")
const OPERATIONS = 'import { defineOperations, query, OperationValidationPolicy } from "@modules/platform/operations";\n'
const ROUTE = `import { Body, Controller, Post } from "@nestjs/common"
import type { OperationReply, OperationRequest } from "@modules/platform/operations"
${OPERATIONS}
export const OPERATIONS = defineOperations({ "plan.read@1": query<{ readonly id: string }, { readonly ok: boolean }>() })
export const OTHER = defineOperations({ "plan.other@1": query<{ readonly id: string }, { readonly ok: boolean }>() })
export type Table = typeof OPERATIONS
`

  test(`\`be-operation-contract\` accepts one route table and rejects half-typed or mismatched routes`, () => {
      const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, TYPED_ROOT)
      ruleTester({ root: TYPED_ROOT, hfs }).run("operation-route-driven-by-table", operationRouteDrivenByTable, {
          valid: [
              { filename: CONTROLLER, code: `${ROUTE}@Controller("api/v1") export class C { @Post("operations") async handle(@Body(new OperationValidationPolicy(OPERATIONS)) request: OperationRequest<Table>): Promise<OperationReply<Table>> { return null as never } }` },
          ],
          invalid: [
              { filename: CONTROLLER, code: `${ROUTE}@Controller("api/v1") export class C { @Post("operations") async handle(@Body() request: OperationRequest<Table>): Promise<{ readonly ok: boolean }> { return { ok: true } } }`, errors: [{ messageId: "half" }] },
              { filename: CONTROLLER, code: `${ROUTE}@Controller("api/v1") export class C { @Post("operations") async handle(@Body() request: OperationRequest<Table>): Promise<OperationReply<typeof OTHER>> { return null as never } }`, errors: [{ messageId: "table" }] },
              { filename: CONTROLLER, code: `${ROUTE}@Controller("api/v1") export class C { @Post("operations") async handle(@Body() request: OperationRequest<Table>): Promise<OperationReply<Table>> { return null as never } }`, errors: [{ messageId: "validation" }] },
          ],
      })
  })
