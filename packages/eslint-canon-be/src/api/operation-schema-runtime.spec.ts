// proves: BE_OPERATION_CONTRACT
// proves: BE_OPERATION_CONTRACT
/** A generic request is usable only with the schemas and runtime pipe of the same table. */
import test from "node:test"
import { appDeclaration } from "../../fixtures/app.ts"
import { BE_DECLARATION, TYPED_ROOT, at, ruleTester } from "../../fixtures/typed/tester.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { operationRouteDrivenByTable, operationTableSchemas } from "./operations.ts"

const TABLE = at("apps/api/src/operations.ts")
const SPEC = at("src/modules/platform/operations/operations.policy.spec.ts")
const CONTROLLER = at("src/features/api/plan/transport/http/plan-operations.controller.ts")
const HEAD = `import { defineOperations, query, mutation, OperationValidationPolicy } from "@modules/platform/operations"
import { AnyParsedSchema, CoercedInputSchema, DateParsedSchema, DefaultedParsedSchema, EmptyInputSchema, FakeInputSchema, MaybeUndefinedParsedSchema, MaybeVoidParsedSchema, NestedOptionalSchema, NeverParsedSchema, OptionalParsedSchema, PlanInputSchema, PlanOutputSchema, UndefinedParsedSchema, UnknownParsedSchema, VoidParsedSchema } from "@modules/platform/operations/plan.schema"
`
const ENTRY = "query({ input: PlanInputSchema, output: PlanOutputSchema })"
const ROUTE = `${HEAD}import { Body, Controller, Post, ValidationPipe } from "@nestjs/common"
import type { OperationRequest, OperationReply } from "@modules/platform/operations"
const OPERATIONS = defineOperations({ "plan.read@1": ${ENTRY} })
const OTHER = defineOperations({ "plan.other@1": ${ENTRY} })
type Table = typeof OPERATIONS
`
const route = (body: string) => `@Controller("operations") class C { @Post() async invoke(${body} request: OperationRequest<Table>): Promise<OperationReply<Table>> { return null as never } }`

const tester = ruleTester({ root: TYPED_ROOT, hfs: hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, TYPED_ROOT) })

  test(`\`be-operation-contract\`: operation tables require input and output schema declarations in their owners`, () => {
      tester.run("operation-table-schemas", operationTableSchemas, {
          valid: [
              { filename: TABLE, code: `${HEAD}export const OPERATIONS = defineOperations({ "plan.read@1": ${ENTRY}, "plan.close@1": mutation({ input: PlanInputSchema, output: PlanOutputSchema, refusal: ["DENIED"] as const }) })` },
              { filename: TABLE, code: `${HEAD}const input = PlanInputSchema; const output = PlanOutputSchema; const options = { input, output }; const read = query(options); const entries = { "plan.read@1": read }; export const OPERATIONS = defineOperations(entries)` },
              { filename: TABLE, code: `${HEAD}import type { OperationContract } from "@modules/platform/operations"; const entries: { readonly "plan.read@1": OperationContract<{ readonly id: string }, { readonly ok: boolean }, never> } = { "plan.read@1": ${ENTRY} }; export const OPERATIONS = defineOperations(entries)` },
              { filename: TABLE, code: `${HEAD}import * as schemas from "@modules/platform/operations/plan.schema"; const entries = { "plan.read@1": query({ input: schemas.PlanInputSchema, output: schemas.PlanOutputSchema }) }; export const OPERATIONS = defineOperations({ ...entries })` },
              { filename: TABLE, code: `${HEAD}import { defineOperations as register, query as read } from "@modules/platform/operations"; export const OPERATIONS = register({ "plan.read@1": read({ input: PlanInputSchema, output: PlanOutputSchema }) })` },
              { filename: TABLE, code: `${HEAD}import { PlanInputSchema as Input, PlanOutputSchema as Output } from "@modules/platform/operations"; export const OPERATIONS = defineOperations({ "plan.read@1": query({ input: Input, output: Output }) })` },
              // A spec keeps a stub table to itself and serves no operation, so `be-operation-contract` does not judge it.
              { filename: SPEC, code: `${HEAD}const STUB = defineOperations({ "plan.read@1": query({ input: FakeInputSchema, output: PlanOutputSchema }) })` },
              // Contract type declarations are also checked separately for decidability.
              { filename: TABLE, code: `${HEAD}const contract = query<{ readonly id: string }, { readonly ok: boolean }>()` },
          ],
          invalid: [
              { filename: TABLE, code: `${HEAD}export const OPERATIONS = defineOperations({ "plan.read@1": query<{ readonly id: string }, { readonly ok: boolean }>() })`, errors: [{ messageId: "schemas", data: { operation: "plan.read@1" } }] },
              { filename: TABLE, code: `${HEAD}export const OPERATIONS = defineOperations({ "plan.read@1": query({ input: PlanInputSchema }) })`, errors: [{ messageId: "schemas" }] },
              { filename: TABLE, code: `${HEAD}const fake = { safeParse(value: unknown) { return { success: true } } }; export const OPERATIONS = defineOperations({ "plan.read@1": query({ input: fake, output: PlanOutputSchema }) })`, errors: [{ messageId: "schemas" }] },
              { filename: TABLE, code: `${HEAD}export const OPERATIONS = defineOperations({ "plan.read@1": query({ input: { safeParse(value: unknown) { return { success: true } } }, output: PlanOutputSchema }) })`, errors: [{ messageId: "schemas" }] },
              { filename: TABLE, code: `${HEAD}export const OPERATIONS = defineOperations({ "plan.read@1": query({ input: FakeInputSchema, output: PlanOutputSchema }) })`, errors: [{ messageId: "schemas" }] },
              { filename: at("src/features/api/plan/plan.schema.ts"), code: `${HEAD}declare const Input: typeof PlanInputSchema; export const OPERATIONS = defineOperations({ "plan.read@1": query({ input: Input, output: PlanOutputSchema }) })`, errors: [{ messageId: "schemas" }] },
              { filename: at("src/modules/platform/operations/private.schema.ts"), code: `${HEAD}declare const Input: typeof PlanInputSchema; export const OPERATIONS = defineOperations({ "plan.read@1": query({ input: Input, output: PlanOutputSchema }) })`, errors: [{ messageId: "schemas" }] },
              // a table a spec exports can be imported by production code, so it is judged like any table
              { filename: SPEC, code: `${HEAD}export const OPERATIONS = defineOperations({ "plan.read@1": query({ input: FakeInputSchema, output: PlanOutputSchema }) })`, errors: [{ messageId: "schemas" }] },
              { filename: SPEC, code: `${HEAD}const STUB = defineOperations({ "plan.read@1": query({ input: FakeInputSchema, output: PlanOutputSchema }) }); export { STUB }`, errors: [{ messageId: "schemas" }] },
              { filename: SPEC, code: `${HEAD}const STUB = defineOperations({ "plan.read@1": query({ input: FakeInputSchema, output: PlanOutputSchema }) }); export default STUB`, errors: [{ messageId: "schemas" }] },
              { filename: SPEC, code: `${HEAD}export const OPERATIONS = defineOperations({ "plan.read@1": query({ input: FakeInputSchema, output: PlanOutputSchema }) }) as const`, errors: [{ messageId: "schemas" }] },
              // the same stub table in a production file of the capability is judged
              { filename: at("src/modules/platform/operations/operations.contracts.ts"), code: `${HEAD}export const OPERATIONS = defineOperations({ "plan.read@1": query({ input: FakeInputSchema, output: PlanOutputSchema }) })`, errors: [{ messageId: "schemas" }] },
              { filename: TABLE, code: `${HEAD}export const OPERATIONS = defineOperations({})`, errors: [{ messageId: "table" }] },
              { filename: TABLE, code: `${HEAD}export const OPERATIONS = defineOperations()`, errors: [{ messageId: "table" }] },
          ],
      })
  })

  test(`\`be-operation-contract\`: request validation uses the canon pipe and the exact operation table`, () => {
      tester.run("operation-route-driven-by-table", operationRouteDrivenByTable, {
          valid: [
              { filename: CONTROLLER, code: `${ROUTE}${route("@Body(new OperationValidationPolicy(OPERATIONS))")}` },
              { filename: CONTROLLER, code: `${ROUTE}import { OperationValidationPolicy as Validate } from "@modules/platform/operations"; const alias = OPERATIONS; const pipe = new Validate(alias); ${route("@Body(pipe)")}` },
              { filename: CONTROLLER, code: `${ROUTE.replace("type Table = typeof OPERATIONS", "const typed: Readonly<typeof OPERATIONS> = OPERATIONS; type Table = typeof typed")}${route("@Body(new OperationValidationPolicy(typed))")}` },
          ],
          invalid: [
              { filename: CONTROLLER, code: `${ROUTE}${route("@Body()")}`, errors: [{ messageId: "validation" }] },
              { filename: CONTROLLER, code: `${ROUTE}${route("@Body(new ValidationPipe())")}`, errors: [{ messageId: "validation" }] },
              { filename: CONTROLLER, code: `${ROUTE}${route("@Body(new OperationValidationPolicy(OTHER))")}`, errors: [{ messageId: "validation" }] },
              { filename: CONTROLLER, code: `${ROUTE}${route("@Body('input', new OperationValidationPolicy(OPERATIONS))")}`, errors: [{ messageId: "validation" }] },
              { filename: CONTROLLER, code: `${ROUTE}${route("@Body(new OperationValidationPolicy({} as Table))")}`, errors: [{ messageId: "validation" }] },
              { filename: CONTROLLER, code: `${ROUTE}declare const selected: Table; ${route("@Body(new OperationValidationPolicy(selected))")}`, errors: [{ messageId: "validation" }] },
              { filename: CONTROLLER, code: `${ROUTE.replace(", OperationValidationPolicy", "")}class OperationValidationPolicy { constructor(_table: unknown) {} } ${route("@Body(new OperationValidationPolicy(OPERATIONS))")}`, errors: [{ messageId: "validation" }] },
          ],
      })
  })
