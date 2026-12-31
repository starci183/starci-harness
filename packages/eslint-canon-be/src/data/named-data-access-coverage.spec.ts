/** `be-unnamed-data-access` proves every shipped data-access enforcer. */
// proves: BE_UNNAMED_DATA_ACCESS
// proves: BE_UNNAMED_DATA_ACCESS
import test from "node:test"
import { noEagerRelation } from "./data-access.ts"
import { appDeclaration } from "../../fixtures/app.ts"
import { BE_DECLARATION, PLAIN_ROOT, at, ruleTester } from "../../fixtures/tester.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
const ENTITY = at("src/modules/domain/order/persistence/entities/order.entity.ts")

test(`\`be-unnamed-data-access\` accepts direct named data access and rejects every forbidden alternative`, () => {
      const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, PLAIN_ROOT)

      ruleTester({ hfs }).run("no-eager-relation", noEagerRelation, {
          valid: [{ filename: ENTITY, code: "class CartItemEntity { @ManyToOne(() => OrderEntity, { eager: false }) order: OrderEntity }" }],
          invalid: [{ filename: ENTITY, code: "class CartItemEntity { @ManyToOne(() => OrderEntity, { eager: true }) order: OrderEntity }", errors: [{ messageId: "eager" }] }],
      })
  })
