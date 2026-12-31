// proves: BE_LOGGER_REQUIRED
// proves: BE_DEFAULT_DENY
// proves: BE_INPUT_BOUNDED
// proves: BE_CONFIG_OWNER
import test from "node:test"
import { appDeclaration } from "../../fixtures/app.ts"
import { at, BE_DECLARATION, ruleTester, PLAIN_ROOT } from "../../fixtures/tester.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { noUntypedBody } from "../auth/default-deny.ts"
const CONTROLLER = at("src/features/api/plan/transport/http/create-plan.controller.ts")

  test(`\`be-default-deny\` default deny valid and invalid cases`, () => {
      const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, PLAIN_ROOT)
      const tester = ruleTester({ hfs })
      tester.run("no-untyped-body", noUntypedBody, {
          valid: [{ filename: CONTROLLER, code: "class C { create(@Body() body: CreatePlanRequest) {} }" }],
          invalid: [{ filename: CONTROLLER, code: "class C { create(@Body() body: unknown) {} }", errors: [{ messageId: "untyped" }] }],
      })
  })
