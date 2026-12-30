// proves: BE_PUBLIC_REASON_CLOSED
import assert from "node:assert/strict"
import test from "node:test"
import { at, typedTester } from "../../fixtures/typed/tester.ts"
import { noUntypedBody } from "./default-deny.ts"

const tester = typedTester()
const CONTROLLER = at("src/features/api/plan/transport/http/create-plan.controller.ts")
const RESOLVER = at("src/features/api/plan/transport/graphql/create-plan.resolver.ts")

test("a body or argument is typed, never unknown, any or GraphQLJSON", () => {
  assert.doesNotThrow(() => {
      tester.run("no-untyped-body", noUntypedBody, {
          valid: [
              { filename: CONTROLLER, code: "class C { create(@Body() body: CreatePlanRequest) {} }" },
              { filename: CONTROLLER, code: "class C { create(@Body('id') id: string) {} }" },
              { filename: RESOLVER, code: "class R { create(@Args('input') input: CreatePlanInput) {} }" },
              { filename: CONTROLLER, code: "class C { create(@Query() query: unknown) {} }" },
              { filename: RESOLVER, code: "import GraphQLJSON from 'graphql-type-json'\nconst x = 1" },
              { filename: CONTROLLER, code: "class C { create(@Body() body: Record<string, string>) {} }" },
              { filename: CONTROLLER, code: "switch (input.kind) { case 'a': break }" },
              { filename: at("src/modules/domain/plan/plan.service.ts"), code: "switch (input.operation) { case 'a': break }" },
          ],
          invalid: [
              { filename: CONTROLLER, code: "class C { create(@Body() body: unknown) {} }", errors: [{ messageId: "untyped" }] },
              { filename: CONTROLLER, code: "class C { create(@Body() body: any) {} }", errors: [{ messageId: "untyped" }] },
              { filename: CONTROLLER, code: "class C { create(@Body() body) {} }", errors: [{ messageId: "untyped" }] },
              { filename: CONTROLLER, code: "class C { create(@Body() body: object) {} }", errors: [{ messageId: "untyped" }] },
              { filename: CONTROLLER, code: "class C { create(@Body() body: Record<string, unknown>) {} }", errors: [{ messageId: "untyped" }] },
              { filename: CONTROLLER, code: "class C { create(@Body() body: {}) {} }", errors: [{ messageId: "untyped" }] },
              { filename: RESOLVER, code: "class R { create(@Args() args: unknown) {} }", errors: [{ messageId: "untyped" }] },
              { filename: RESOLVER, code: "switch (input.operation) { case 'a': break }", errors: [{ messageId: "operationSwitch" }] },
          ],
      })
  })
})

