/** `be-transaction-external-call` proves that external effects follow transaction commit. */
// proves: BE_TRANSACTION_EXTERNAL_CALL
// proves: BE_TRANSACTION_EXTERNAL_CALL
import test from "node:test"
import { appDeclaration } from "../../fixtures/app.ts"
import { BE_DECLARATION, TYPED_ROOT, at, ruleTester } from "../../fixtures/typed/tester.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { noExternalCallInTransaction } from "./data-access.ts"

const HANDLER = at("src/features/api/checkout/application/place.handler.ts")
const IMPORTS = 'import { EntityManager } from "typeorm"; import { StripeClient } from "@modules/integrations/stripe/stripe.client"; declare class OrderEntity {}; declare const manager: EntityManager; declare const stripe: StripeClient;\n'

test(`\`be-transaction-external-call\` accepts calls after commit and rejects calls inside transactions`, () => {
      const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, TYPED_ROOT)
      ruleTester({ root: TYPED_ROOT, hfs }).run("no-external-call-in-transaction", noExternalCallInTransaction, {
          valid: [
              { filename: HANDLER, code: IMPORTS + 'manager.transaction(async tx => { const later = () => fetch("/"); return later })' },
              { filename: HANDLER, code: IMPORTS + 'manager.transaction(async tx => () => globalThis.fetch("/"))' },
              { filename: HANDLER, code: IMPORTS + 'await manager.transaction(async (tx) => { await tx.save(OrderEntity) }); await stripe.charge("1")' },
              { filename: HANDLER, code: IMPORTS + 'await manager.transaction(async (tx) => { await tx.save(OrderEntity) }); await fetch("https://example.test")' },
          ],
          invalid: [
              { filename: HANDLER, code: IMPORTS + 'manager.transaction(async tx => { await globalThis.fetch("/") })', errors: [{ messageId: "external" }] },
              { filename: HANDLER, code: IMPORTS + 'manager.transaction(async tx => { const send = () => fetch("/"); return send() })', errors: [{ messageId: "external" }] },
              { filename: HANDLER, code: IMPORTS + 'manager.transaction(async tx => (() => fetch("/"))())', errors: [{ messageId: "external" }] },
              {
                  filename: HANDLER,
                  code: IMPORTS + 'await manager.transaction(async (tx) => { await tx.save(OrderEntity); await stripe.charge("1") })',
                  errors: [{ messageId: "external" }],
              },
              {
                  filename: HANDLER,
                  code: IMPORTS + 'await manager.transaction(async (tx) => { await tx.save(OrderEntity); await fetch("https://example.test") })',
                  errors: [{ messageId: "external" }],
              },
          ],
      })
  })
